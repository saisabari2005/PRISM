# Unified Entity Extraction Architecture
## Refactoring Summary (NER Layer Deduplication)

### Problem: Entity Extraction Was Duplicated 3-5 Times

| Entity | Parser | Ensemble NER | Local NER | ATS Scorer | AI Analyzer |
|--------|--------|-------------|-----------|------------|-------------|
| Email  | ✅ regex | ✅ regex | ✅ regex | ❌ | ✅ LLM |
| Phone  | ✅ regex | ✅ regex | ✅ regex | ❌ | ✅ LLM |
| Name   | ✅ heuristic | ✅ BERT+spaCy | ❌ | ❌ | ❌ |
| Skills | ✅ section split | ✅ BERT+phrase | ✅ pattern | ✅ regex | ✅ LLM |
| Sections | ✅ compiled patterns | ❌ | ❌ | ✅ own patterns | ✅ LLM |

Each layer independently re-extracted the same entities, leading to:
- Inconsistent results (different regex patterns → different outputs)
- Wasted computation (parsing the same text 3x)
- Maintenance burden (fix a regex in one place, forget another)

---

### Solution: Layered Pipeline with Single Source of Truth

```
┌─────────────────────────────────────────────────────┐
│                  RESUME TEXT (input)                  │
└──────────────┬──────────────────┬────────────────────┘
               │                  │
     ┌─────────▼─────────┐  ┌────▼──────────────┐
     │   ResumeParser     │  │   EnsembleNER      │
     │   (STRUCTURE)      │  │   (ENTITIES)        │
     │                    │  │                     │
     │ • Section detection│  │ • BERT NER          │
     │ • Contact regex    │  │ • spaCy NER         │
     │ • Name heuristic   │  │ • Pattern matching  │
     │ • Experience parse │  │ • Weighted voting   │
     │ • Education parse  │  │                     │
     └─────────┬──────────┘  └────┬───────────────┘
               │                  │
     ┌─────────▼──────────────────▼───────────────┐
     │           EntityResolver                     │
     │           (MERGE + DEDUP)                    │
     │                                              │
     │ • Contact: parser wins (anchored regex)      │
     │ • Name: NER wins if confident (>0.8)         │
     │ • Skills: UNION (parser section + NER full)  │
     │ • Companies: NER fills parser gaps            │
     │ • Sections: preserved in _sections_raw       │
     └──────────────┬──────────────────────────────┘
                    │
        ┌───────────▼───────────────┐
        │     ParsedResume          │
        │     (canonical output)    │
        └───────┬───────────────────┘
                │
    ┌───────────┼──────────────────────────────┐
    │           │                              │
┌───▼───┐  ┌───▼────────────┐   ┌──────────────▼──────────┐
│ ATS   │  │ Deterministic  │   │ AI Analyzer             │
│Scorer │  │ Scorer         │   │ (LLM fact extraction)   │
│       │  │                │   │                         │
│ Uses  │  │ Uses LLM facts │   │ Extracts:               │
│ pre-  │  │ for scoring    │   │ • Quality signals       │
│parsed │  │                │   │ • JD alignment          │
│sections│ │                │   │ • Suggestions           │
│(no    │  │                │   │ • Skill gaps            │
│re-    │  │                │   │                         │
│parse) │  │                │   │ Does NOT: re-extract    │
│       │  │                │   │ contact/sections/skills │
└───────┘  └────────────────┘   └─────────────────────────┘
```

---

### What Changed

#### New Files
- **`services/entity_resolver.py`** — Central merge logic for parser + NER entities

#### Modified Files
- **`services/parser.py`**
  - Added `parse_resume_text()` — text-based entry point (no temp file needed)
  - Added `parse_with_ner()` — integrated pipeline (parser + NER + resolve)
  - Added `_sections_raw` dict to `ParsedResume` for downstream section consumers
  
- **`services/ats_scorer.py`**
  - `calculate_score()` accepts `pre_parsed_sections` parameter
  - `calculate_ats_score()` forwards `pre_parsed_sections`
  - Falls back to own parsing if `pre_parsed_sections` not provided (backward compat)

- **`routers/analyze.py`**
  - Added Step 0: structural parse via `ResumeParser.parse_with_ner()`
  - ATS scorer receives `pre_parsed_sections` from EntityResolver
  - `/parse` endpoint uses `parse_with_ner()` instead of temp-file approach
  - `/ats-score` endpoint uses unified pipeline

#### Unchanged (intentionally)
- **`services/ensemble_ner.py`** — Already well-designed, no changes needed
- **`services/deterministic_scorer.py`** — Consumes LLM facts, not parser output
- **`services/ai_analyzer.py`** — LLM extraction is independent (separate concern)

---

### Key Design Decisions

1. **Parser regex for contact info wins over NER regex** — parser uses anchored patterns with digit-count validation, NER uses broader patterns. Parser is more precise for structured fields.

2. **NER for names wins over parser heuristic** — parser uses "first capitalized line" which is fragile. BERT+spaCy can recognize names in context.

3. **Skills are UNIONED** — parser finds skills in the Skills section (high precision), NER finds skills mentioned anywhere in experience/projects (high recall). Union gives best coverage.

4. **ATS scorer keeps its own skill extraction** — deliberate! ATS scoring must be 100% deterministic, which means it can't depend on NER (which may use ML models). It only consumes pre-parsed *sections*, not entities.

5. **Backward compatibility preserved** — all new parameters are optional with `None` defaults. Existing callers continue to work without changes.
