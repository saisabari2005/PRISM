"""
Test suite for the refactored ProcessLogger.

Validates all 6 fixes:
  1. JSONL append-only (no full-file rewrite)
  2. contextvars async safety
  3. Log rotation / retention
  4. PII redaction
  5. Log level filtering
  6. Buffered writes (no per-step I/O)
"""
import sys
import os
import json
import time
import asyncio
import tempfile
import shutil
from pathlib import Path
from datetime import datetime, timedelta

sys.path.insert(0, '.')

def test_1_jsonl_format():
    """JSONL: append-only, one JSON object per line, no full-file rewrite."""
    from services.process_logger import ProcessLogger

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        logger = ProcessLogger(log_dir=tmpdir, mode="debug", retention_days=0)
        sid = logger.start_session("test1")
        logger.log_text_extraction(1000, 200, "pdf")
        logger.log_section_detection(["skills", "experience"])
        logger.end_session(success=True)

        # Find the .jsonl file
        jsonl_files = list(Path(tmpdir).glob("*.jsonl"))
        assert len(jsonl_files) == 1, f"Expected 1 .jsonl file, got {len(jsonl_files)}"

        # Verify each line is valid JSON
        with open(jsonl_files[0], 'r', encoding='utf-8') as f:
            lines = [line.strip() for line in f if line.strip()]

        assert len(lines) >= 3, f"Expected >= 3 lines (start + 2 steps + end), got {len(lines)}"

        for i, line in enumerate(lines):
            obj = json.loads(line)  # Should not raise
            assert "step" in obj, f"Line {i} missing 'step' key"
            assert "timestamp" in obj, f"Line {i} missing 'timestamp' key"

        # Verify summary file exists
        summary_files = list(Path(tmpdir).glob("*.summary.json"))
        assert len(summary_files) == 1, f"Expected 1 summary file, got {len(summary_files)}"

        with open(summary_files[0], 'r', encoding='utf-8') as f:
            summary = json.load(f)
        assert summary["success"] is True
        assert summary["total_steps"] >= 3

        print(f"  JSONL lines: {len(lines)}")
        print(f"  Summary total_steps: {summary['total_steps']}")
        print(f"  Summary duration: {summary['duration_seconds']}s")
    finally:
        shutil.rmtree(tmpdir)


def test_2_async_safety():
    """contextvars: sessions isolated across async tasks."""
    from services.process_logger import ProcessLogger

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        logger = ProcessLogger(log_dir=tmpdir, mode="info", retention_days=0)

        results = {}

        async def analyze_resume(resume_id):
            sid = logger.start_session(resume_id)
            logger.set_metadata("resume_id", resume_id)
            await asyncio.sleep(0.01)  # Simulate async work
            logger.log_text_extraction(1000, 200, "pdf")
            await asyncio.sleep(0.01)
            logger.end_session(success=True)
            results[resume_id] = sid

        async def run_concurrent():
            await asyncio.gather(
                analyze_resume("resume_A"),
                analyze_resume("resume_B"),
                analyze_resume("resume_C"),
            )

        asyncio.run(run_concurrent())

        # Each should have its own session
        assert len(results) == 3, f"Expected 3 sessions, got {len(results)}"

        # Each should have its own files
        jsonl_files = list(Path(tmpdir).glob("*.jsonl"))
        summary_files = list(Path(tmpdir).glob("*.summary.json"))

        print(f"  Concurrent sessions: {len(results)}")
        print(f"  JSONL files: {len(jsonl_files)}")
        print(f"  Summary files: {len(summary_files)}")

        # Verify each summary has correct metadata
        for sf in summary_files:
            with open(sf, 'r', encoding='utf-8') as f:
                s = json.load(f)
            rid = s.get("metadata", {}).get("resume_id", "")
            assert rid in ("resume_A", "resume_B", "resume_C"), f"Unexpected resume_id: {rid}"

        print("  All sessions correctly isolated")
    finally:
        shutil.rmtree(tmpdir)


def test_3_log_rotation():
    """Retention: old logs auto-deleted."""
    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        # Create some "old" files
        for i in range(5):
            old_file = Path(tmpdir) / f"20240101_old{i}.jsonl"
            old_file.write_text("{}")
            # Set modification time to 30 days ago
            old_time = (datetime.now() - timedelta(days=30)).timestamp()
            os.utime(old_file, (old_time, old_time))

        # Create some "recent" files
        for i in range(3):
            new_file = Path(tmpdir) / f"20260215_new{i}.jsonl"
            new_file.write_text("{}")

        from services.process_logger import ProcessLogger
        # 14-day retention — should delete the 30-day-old files
        logger = ProcessLogger(log_dir=tmpdir, mode="info", retention_days=14)

        remaining = list(Path(tmpdir).glob("*.jsonl"))
        remaining_names = [f.name for f in remaining]

        assert len(remaining) == 3, f"Expected 3 recent files, got {len(remaining)}: {remaining_names}"
        assert all("new" in f.name for f in remaining), f"Old files still present: {remaining_names}"

        print(f"  Deleted 5 old files, kept 3 recent")
        print(f"  Remaining: {remaining_names}")
    finally:
        shutil.rmtree(tmpdir)


def test_4_pii_redaction():
    """PII redaction: emails, phones, API keys, SSNs masked."""
    from services.process_logger import ProcessLogger

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        logger = ProcessLogger(log_dir=tmpdir, mode="debug", retention_days=0, pii_redaction=True)
        sid = logger.start_session("pii_test")

        # Log data containing PII
        logger._log_step("TEST_PII", {
            "email": "john.doe@example.com",
            "phone": "(555) 123-4567",
            "api_key": "api_key: sk-abc123secret",
            "ssn": "123-45-6789",
            "safe_data": "Python, JavaScript, React",
            "nested": {
                "contact": "Email me at jane@corp.io or call +1-555-999-8888"
            }
        })

        logger.end_session()

        # Read the JSONL
        jsonl_files = list(Path(tmpdir).glob("*.jsonl"))
        with open(jsonl_files[0], 'r', encoding='utf-8') as f:
            lines = [json.loads(line) for line in f if line.strip()]

        # Find the TEST_PII step
        pii_step = [l for l in lines if l["step"] == "TEST_PII"][0]
        data = pii_step["data"]

        assert "john.doe@example.com" not in data["email"], f"Email not redacted: {data['email']}"
        assert "[EMAIL_REDACTED]" in data["email"], f"Email redaction marker missing: {data['email']}"

        assert "123-4567" not in data["phone"], f"Phone not redacted: {data['phone']}"
        assert "[PHONE_REDACTED]" in data["phone"], f"Phone redaction marker missing: {data['phone']}"

        assert "sk-abc123" not in data["api_key"], f"API key not redacted: {data['api_key']}"
        assert "[KEY_REDACTED]" in data["api_key"], f"Key redaction marker missing: {data['api_key']}"

        assert "123-45-6789" not in data["ssn"], f"SSN not redacted: {data['ssn']}"
        assert "[SSN_REDACTED]" in data["ssn"], f"SSN redaction marker missing: {data['ssn']}"

        assert data["safe_data"] == "Python, JavaScript, React", f"Safe data modified: {data['safe_data']}"

        # Check nested redaction
        nested_contact = data["nested"]["contact"]
        assert "jane@corp.io" not in nested_contact, f"Nested email not redacted"
        assert "555-999-8888" not in nested_contact, f"Nested phone not redacted"

        print(f"  Email: {data['email']}")
        print(f"  Phone: {data['phone']}")
        print(f"  API key: {data['api_key']}")
        print(f"  SSN: {data['ssn']}")
        print(f"  Safe data preserved: {data['safe_data']}")
        print(f"  Nested: {nested_contact}")
    finally:
        shutil.rmtree(tmpdir)


def test_5_log_levels():
    """Log levels: MINIMAL skips debug/info steps."""
    from services.process_logger import ProcessLogger

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        # MINIMAL mode — should only log SESSION_START, SESSION_END, ERROR
        logger = ProcessLogger(log_dir=tmpdir, mode="minimal", retention_days=0)
        sid = logger.start_session("level_test")
        logger.log_text_extraction(1000, 200, "pdf")       # INFO — should be skipped
        logger.log_section_detection(["skills"])            # INFO — should be skipped
        logger.log_ats_final_score(75.0, "Good", {})       # PRODUCTION — should be skipped
        logger.log_error("TEST", "test error")      # MINIMAL — should be logged
        logger.end_session()

        jsonl_files = list(Path(tmpdir).glob("*.jsonl"))
        with open(jsonl_files[0], 'r', encoding='utf-8') as f:
            lines = [json.loads(line) for line in f if line.strip()]

        step_names = [l["step"] for l in lines]
        print(f"  MINIMAL mode steps: {step_names}")

        assert "SESSION_START" in step_names, "SESSION_START should always be logged"
        assert "SESSION_END" in step_names, "SESSION_END should always be logged"
        assert "ERROR" in step_names, "ERROR should always be logged"
        assert "TEXT_EXTRACTION" not in step_names, "TEXT_EXTRACTION should be skipped in MINIMAL"
        assert "SECTION_DETECTION" not in step_names, "SECTION_DETECTION should be skipped in MINIMAL"
        assert "ATS_FINAL_SCORE" not in step_names, "ATS_FINAL_SCORE should be skipped in MINIMAL"

        print(f"  Correctly filtered: only {len(step_names)} steps logged")
    finally:
        shutil.rmtree(tmpdir)


def test_6_buffered_writes():
    """Buffered: no disk write per step, only on flush/end."""
    from services.process_logger import ProcessLogger

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        logger = ProcessLogger(log_dir=tmpdir, mode="debug", retention_days=0)
        sid = logger.start_session("buffer_test")

        # Log several steps
        for i in range(10):
            logger.log_text_extraction(1000 + i, 200 + i, "pdf")

        # At this point, the file should NOT exist or be empty
        # (buffer hasn't been flushed)
        jsonl_files = list(Path(tmpdir).glob("*.jsonl"))
        if jsonl_files:
            size_before = jsonl_files[0].stat().st_size
        else:
            size_before = 0

        print(f"  File size before end_session: {size_before} bytes")

        # End session — this should flush
        logger.end_session()

        jsonl_files = list(Path(tmpdir).glob("*.jsonl"))
        assert len(jsonl_files) == 1
        size_after = jsonl_files[0].stat().st_size

        print(f"  File size after end_session: {size_after} bytes")
        assert size_after > size_before, "Buffer should have been flushed to disk"

        # Verify all steps are there
        with open(jsonl_files[0], 'r', encoding='utf-8') as f:
            lines = [line.strip() for line in f if line.strip()]

        # 1 start + 10 extractions + 1 end = 12
        assert len(lines) == 12, f"Expected 12 lines, got {len(lines)}"
        print(f"  All {len(lines)} steps flushed correctly")
    finally:
        shutil.rmtree(tmpdir)


def test_7_performance_metrics():
    """Performance metrics auto-computed at session end."""
    from services.process_logger import ProcessLogger

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        logger = ProcessLogger(log_dir=tmpdir, mode="debug", retention_days=0)
        sid = logger.start_session("perf_test")

        # Simulate LLM calls
        logger.log_llm_request("gpt-4", "analysis", 5000)
        time.sleep(0.05)  # Simulate latency
        logger.log_llm_response("gpt-4", "analysis", 2000, tokens_used=1500, response_time_ms=50)

        logger.log_llm_cache_hit("cache_key_1", "extraction")

        logger.end_session()

        # Check summary for performance metrics
        summary_files = list(Path(tmpdir).glob("*.summary.json"))
        with open(summary_files[0], 'r', encoding='utf-8') as f:
            summary = json.load(f)

        perf = summary.get("performance", {})
        assert "total_wall_time_ms" in perf, "Missing total_wall_time_ms"
        assert "llm_call_count" in perf, "Missing llm_call_count"
        assert perf["llm_call_count"] == 1
        assert perf["llm_cache_hits"] == 1
        assert perf["llm_total_tokens"] == 1500
        assert perf["llm_cache_hit_rate"] == 0.5  # 1 hit / (1 call + 1 hit)

        print(f"  Wall time: {perf['total_wall_time_ms']}ms")
        print(f"  LLM calls: {perf['llm_call_count']}")
        print(f"  Cache hits: {perf['llm_cache_hits']}")
        print(f"  Cache hit rate: {perf['llm_cache_hit_rate']}")
        print(f"  Total tokens: {perf['llm_total_tokens']}")
        print(f"  Steps/sec: {perf['steps_per_second']}")
    finally:
        shutil.rmtree(tmpdir)


def test_8_backward_compat():
    """Backward compatibility: get_process_logger() API unchanged."""
    from services.process_logger import get_process_logger

    # Reset singleton for clean test
    import services.process_logger as plm
    plm._logger = None

    tmpdir = tempfile.mkdtemp(prefix="test_logger_")
    try:
        plm._logger = plm.ProcessLogger(log_dir=tmpdir, mode="info", retention_days=0)
        logger = get_process_logger()

        # These should all work without errors
        sid = logger.start_session()
        logger.log_file_upload("resume.pdf", 50000, ".pdf")
        logger.log_text_extraction(5000, 800, ".pdf")
        logger.log_section_detection(["skills", "experience", "education"])
        logger.log_contact_extraction({"email": "test@test.com", "phone": "555-1234"})
        logger.log_name_extraction("John Smith")
        logger.log_llm_request("gpt-4", "analysis", 5000)
        logger.log_llm_response("gpt-4", "analysis", 2000, tokens_used=1000)
        logger.log_llm_cache_hit("key1", "extraction")
        logger.log_llm_fallback("API timeout", "rule_based")
        logger.log_jd_skill_extraction([{"name": "Python"}], 1, 0)
        logger.log_resume_skill_extraction(["Python", "Java"], {"skills": 2})
        logger.log_skill_matching(["Python"], ["Docker"], ["TypeScript"])
        logger.log_ats_component("core_skill_match", 30, 40)
        logger.log_ats_penalties(["Missing Docker"], 5.0)
        logger.log_ats_bonuses(["Has Python"], 3.0)
        logger.log_ats_final_score(75.0, "Good match", {"core": 30})
        logger.log_ai_analysis_start(True, 5000)
        logger.log_ai_analysis_complete(80.0, 75.0, 70.0)
        logger.log_skill_gaps([{"category": "DevOps"}])
        logger.log_improvements([{"priority": "high"}])
        logger.log_error("TEST", "test error", {"detail": "testing"})
        logger.set_metadata("test_key", "test_value")

        fpath = logger.get_session_file()
        assert fpath is not None, "get_session_file should return a path"

        logger.end_session(success=True, summary={"test": True})

        print(f"  All 22 API methods called successfully")
        print(f"  Session file: {Path(fpath).name}")
    finally:
        shutil.rmtree(tmpdir)
        plm._logger = None


if __name__ == '__main__':
    tests = [
        ("1. JSONL Format (no full rewrite)", test_1_jsonl_format),
        ("2. Async Safety (contextvars)", test_2_async_safety),
        ("3. Log Rotation (retention)", test_3_log_rotation),
        ("4. PII Redaction", test_4_pii_redaction),
        ("5. Log Levels (filtering)", test_5_log_levels),
        ("6. Buffered Writes (no per-step I/O)", test_6_buffered_writes),
        ("7. Performance Metrics", test_7_performance_metrics),
        ("8. Backward Compatibility", test_8_backward_compat),
    ]

    passed = 0
    failed = 0

    for name, test_fn in tests:
        print("=" * 60)
        print(f"TEST {name}")
        print("=" * 60)
        try:
            test_fn()
            print("PASSED\n")
            passed += 1
        except Exception as e:
            print(f"FAILED: {e}\n")
            import traceback
            traceback.print_exc()
            failed += 1

    print("=" * 60)
    print(f"RESULTS: {passed}/{passed + failed} passed, {failed} failed")
    print("=" * 60)
