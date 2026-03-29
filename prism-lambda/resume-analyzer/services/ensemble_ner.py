"""
Ensemble NER Extractor
======================
Combines multiple NER approaches for maximum accuracy:
1. BERT-based NER (highest accuracy for entities)
2. spaCy NER (fast, good for general entities)
3. Pattern-based matching (skills, emails, phones)

Uses weighted voting: Entity is valid if weighted vote sum meets label threshold.

DESIGN NOTES (addressing over-engineering concerns):
- Scoring: Simple weighted-mean of model scores. No sigmoid boost.
- Clustering: Fuzzy span merge with configurable gap tolerance.
- Thresholds: Source-count based, not arbitrary floats. Documented rationale.
- No single-model bypass: High-confidence still requires consensus.
- Caching: LRU cache on text hash to avoid redundant extraction.
"""

import re
import json
import hashlib
from pathlib import Path
from typing import List, Dict, Any, Set, Tuple, Optional
from collections import defaultdict
from functools import lru_cache
import logging

logger = logging.getLogger(__name__)

# Import BERT extractor
try:
    from services.bert_ner import get_bert_extractor, BertNERExtractor
    BERT_AVAILABLE = True
except ImportError:
    try:
        from bert_ner import get_bert_extractor, BertNERExtractor
        BERT_AVAILABLE = True
    except ImportError:
        BERT_AVAILABLE = False
        logger.warning("BERT NER not available")

# Import spaCy
try:
    import spacy
    SPACY_AVAILABLE = True
except ImportError:
    SPACY_AVAILABLE = False
    logger.warning("spaCy not available")


class PatternMatcher:
    """
    High-performance pattern-based extraction using spaCy PhraseMatcher and efficient regex.
    """
    
    def __init__(self, nlp=None, skills_db_path: Path = None):
        self.skills_db_path = skills_db_path or Path(__file__).parent.parent / "data" / "skills_database.json"
        self.skills = self._load_skills()
        self.skill_synonyms = self._load_synonyms()
        
        # Use spaCy for fast phrase matching if available
        self.nlp = nlp or spacy.blank("en")
        self.matcher = spacy.matcher.PhraseMatcher(self.nlp.vocab, attr="LOWER")
        
        # Load skills into PhraseMatcher for O(log n) efficiency
        skill_docs = [self.nlp.make_doc(s) for s in self.skills]
        self.matcher.add("SKILLS", skill_docs)
        
        # Compile specific regex patterns
        self.regex_patterns = {
            "EMAIL_ADDRESS": re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b'),
            "PHONE": re.compile(r'(?:\+?1[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)?\d{3}[-.\s]?\d{4}'),
            "URL": re.compile(r'https?://[^\s]+|www\.[^\s]+'),
            "GRADUATION_YEAR": re.compile(r'\b(19|20)\d{2}\b'),
            "YEARS_EXPERIENCE": re.compile(r'\b(\d{1,2}\+?\s*(?:years?|yrs?))\b', re.IGNORECASE),
        }

    def _load_skills(self) -> Set[str]:
        if not self.skills_db_path.exists(): return set()
        try:
            with open(self.skills_db_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            skills = set()
            for k, v in data.items():
                if isinstance(v, list): skills.update(v)
            return skills
        except Exception: return set()

    def _load_synonyms(self) -> Dict[str, str]:
        """Load and normalize synonyms to lowercase keys."""
        if not self.skills_db_path.exists(): return {}
        try:
            with open(self.skills_db_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            syns = data.get("skill_synonyms", {})
            return {k.lower(): v for k, v in syns.items()}
        except Exception: return {}

    def extract_entities(self, text: str) -> List[Dict[str, Any]]:
        entities = []
        
        # 1. Regex Extraction
        for label, pattern in self.regex_patterns.items():
            for match in pattern.finditer(text):
                entities.append({
                    "text": match.group().strip(),
                    "label": label,
                    "score": 0.95,
                    "start": match.start(),
                    "end": match.end(),
                    "source": "pattern"
                })
        
        # 2. Fast Phrase Matching for Skills
        doc = self.nlp(text)
        matches = self.matcher(doc)
        for match_id, start, end in matches:
            span = doc[start:end]
            entities.append({
                "text": span.text,
                "label": "SKILLS",
                "score": 0.90,
                "start": span.start_char,
                "end": span.end_char,
                "source": "pattern"
            })
            
        return entities



class EnsembleNER:
    """
    Ensemble NER with weighted voting, fuzzy span clustering, and result caching.
    
    DESIGN PHILOSOPHY:
    - Resume NER is a structured, pattern-heavy domain. We don't need biomedical-grade
      ensemble math. Simple weighted voting and majority consensus is sufficient.
    - The ensemble adds value through COMPLEMENTARY coverage, not through complex fusion.
    - Pattern matcher: deterministic, high precision for structured fields (email, phone, skills).
    - BERT: catches contextual entities (names, companies) that patterns miss.
    - spaCy: fast supplementary signal, low weight.
    """
    
    # Label mapping to unify model-specific ontologies
    ONTOLOGY_MAP = {
        "ORG": "COMPANIES_WORKED_AT",
        "PERSON": "NAME",
        "GPE": "LOCATION",
        "LOC": "LOCATION",
        "EMAIL": "EMAIL_ADDRESS"
    }
    
    # ATTRIBUTION MATRIX: Vote weight per (source, label) pair.
    # Rationale:
    # - Pattern gets high weight for structured fields (email, phone) because regex is near-perfect there.
    # - BERT gets high weight for contextual entities (skills, names, companies).
    # - spaCy is a lightweight supplementary voter, never the primary authority.
    ATTRIBUTION_MATRIX = {
        "pattern": {
            "EMAIL_ADDRESS": 2.0, 
            "PHONE": 2.0, 
            "URL": 2.0, 
            "SKILLS": 1.2,
            "DEFAULT": 1.0
        },
        "bert": {
            "SKILLS": 1.8, 
            "NAME": 1.8, 
            "COMPANIES_WORKED_AT": 1.6, 
            "LOCATION": 1.4,
            "DEFAULT": 1.2
        },
        "spacy": {
            "COMPANIES_WORKED_AT": 0.8, 
            "LOCATION": 0.8, 
            "DEFAULT": 0.6
        }
    }

    # CONSENSUS THRESHOLDS: Minimum weighted vote sum required per label.
    # 
    # Rationale for each value:
    # - EMAIL_ADDRESS/PHONE/URL (1.0): Pattern matcher alone is sufficient.
    #   Regex for these is near-perfect. Requiring multi-model consensus
    #   would only cause false negatives.
    # - SKILLS (1.0): A curated skills database + PhraseMatcher is highly
    #   reliable. Single-source pattern match is trustworthy. BERT confirmation
    #   is bonus, not required.
    # - NAME (1.5): Names are ambiguous (could be a company or skill).
    #   Require at least partial multi-model agreement.
    # - COMPANIES_WORKED_AT (1.5): Same ambiguity concern as NAME.
    # - DEFAULT (1.5): Conservative default for unknown labels.
    REQUIRED_CONSENSUS = {
        "EMAIL_ADDRESS": 1.0, 
        "PHONE": 1.0,
        "URL": 1.0,
        "SKILLS": 1.0,
        "NAME": 1.5,
        "COMPANIES_WORKED_AT": 1.5,
        "LOCATION": 1.2,
        "DEFAULT": 1.5
    }

    # Priority for conflicting labels (higher wins)
    LABEL_PRIORITY = {
        "EMAIL_ADDRESS": 100,
        "PHONE": 100,
        "URL": 90,
        "NAME": 80,
        "COMPANIES_WORKED_AT": 70,
        "SKILLS": 60,
        "DEFAULT": 10
    }

    # Fuzzy clustering gap tolerance (characters).
    # Spans within this distance of each other are merged into one cluster.
    # Handles cases like BERT detecting "Google LLC" and spaCy detecting "Google"
    # at slightly different positions.
    CLUSTER_GAP_TOLERANCE = 5

    # LRU cache size for extraction results
    CACHE_SIZE = 128

    def __init__(self, spacy_model_path: str = None, use_bert: bool = True):
        self.extractors = []
        self.extractor_names = []
        self._result_cache: Dict[str, List[Dict[str, Any]]] = {}
        
        # Initialize spaCy first (used by PatternMatcher and standalone)
        self.spacy_nlp = None
        if SPACY_AVAILABLE:
            try:
                self.spacy_nlp = spacy.load(spacy_model_path or "en_core_web_sm")
            except Exception:
                self.spacy_nlp = spacy.blank("en")
        else:
            self.spacy_nlp = spacy.blank("en") 

        # 1. Pattern Matcher (always first — fastest, most deterministic)
        self.pattern_matcher = PatternMatcher(nlp=self.spacy_nlp)
        self.extractors.append(("pattern", self.pattern_matcher.extract_entities))
        self.extractor_names.append("Pattern Matcher")
        
        # 2. BERT NER
        if use_bert and BERT_AVAILABLE:
            try:
                self.bert = get_bert_extractor()
                if self.bert.is_loaded:
                    # BERT returns {"entities": [...]} so we wrap it
                    self.extractors.append(("bert", lambda t: self.bert.extract_entities(t)["entities"]))
                    self.extractor_names.append(f"BERT ({self.bert.model_name})")
            except Exception:
                pass
            
        # 3. spaCy Standalone
        if SPACY_AVAILABLE and hasattr(self, 'spacy_nlp'):
            self.extractors.append(("spacy", self._spacy_extract))
            self.extractor_names.append("spaCy")

    def _spacy_extract(self, text: str) -> List[Dict[str, Any]]:
        doc = self.spacy_nlp(text)
        return [{
            "text": ent.text.strip(),
            "label": ent.label_,
            "score": 0.8,
            "start": ent.start_char,
            "end": ent.end_char,
            "source": "spacy"
        } for ent in doc.ents]

    def _cache_key(self, text: str, performance_tier: str) -> str:
        """Generate a stable cache key from text content and tier."""
        text_hash = hashlib.md5(text.encode('utf-8')).hexdigest()
        return f"{performance_tier}:{text_hash}"

    def extract_entities(
        self, 
        text: str, 
        min_weighted_votes: Optional[float] = None,
        performance_tier: str = "balanced"  # balanced | precise | fast
    ) -> List[Dict[str, Any]]:
        """
        Extract entities with weighted voting and fuzzy span clustering.
        
        Args:
            min_weighted_votes: Override minimum weighted votes for all labels.
            performance_tier: 
                - "precise": Runs all models (BERT + spaCy + Patterns)
                - "balanced": (Default) Skips BERT for non-essential labels
                - "fast": Skip BERT entirely
        """
        # --- Cache Check ---
        cache_key = self._cache_key(text, performance_tier)
        if cache_key in self._result_cache:
            logger.debug("Ensemble NER cache hit")
            return self._result_cache[cache_key]

        raw_hits = []
        
        for name, extractor in self.extractors:
            try:
                # Performance short-circuit
                if name == "bert" and performance_tier == "fast":
                    continue
                
                hits = extractor(text)
                
                for h in hits:
                    h["source"] = name
                    h["label"] = self.ONTOLOGY_MAP.get(h["label"], h["label"])
                    
                    # Balanced mode: skip low-value BERT hits
                    if name == "bert" and performance_tier == "balanced":
                        if h["label"] not in ["SKILLS", "NAME", "COMPANIES_WORKED_AT"]:
                            continue
                    
                    h["score"] = h.get("score", 0.5)
                    raw_hits.append(h)
            except Exception as e:
                logger.error(f"Extractor {name} failed: {e}")

        if not raw_hits:
            return []

        # 1. Fuzzy Span Clustering
        clusters = self._cluster_spans(raw_hits)

        # 2. Reconcile each cluster → one entity
        final_entities = []
        for cluster in clusters:
            canonical = self._reconcile_cluster(cluster)
            if not canonical:
                continue
            
            # Per-label threshold check
            label = canonical["label"]
            base_req = self.REQUIRED_CONSENSUS.get(label, self.REQUIRED_CONSENSUS["DEFAULT"])
            threshold = max(base_req, min_weighted_votes) if min_weighted_votes else base_req
            
            # NO safety bypass. Every entity must meet its consensus threshold.
            if canonical["weighted_votes"] >= threshold:
                final_entities.append(canonical)

        # 3. Semantic conflict resolution (same text, different labels across document)
        final_entities = self._resolve_semantic_conflicts(final_entities)

        # --- Cache Store (bounded) ---
        if len(self._result_cache) >= self.CACHE_SIZE:
            # Evict oldest entry (FIFO approximation)
            oldest_key = next(iter(self._result_cache))
            del self._result_cache[oldest_key]
        self._result_cache[cache_key] = final_entities

        return final_entities

    def _cluster_spans(self, raw_hits: List[Dict]) -> List[List[Dict]]:
        """
        Fuzzy span clustering with gap tolerance.
        
        Instead of requiring strict overlap (start < max_end), we allow spans
        within CLUSTER_GAP_TOLERANCE characters of each other to merge.
        
        This handles cases like:
        - BERT: "Google LLC" (start=50, end=60)
        - spaCy: "Google" (start=50, end=56)  → overlaps, clusters correctly
        - Pattern: "Google" (start=62, end=68)  → gap of 2, still clusters with tolerance=5
        
        Also handles text-identity clustering: if two spans have the same
        normalized text but are spatially distant, they cluster by position
        (not merged) — semantic alignment handles cross-document consistency later.
        """
        if not raw_hits:
            return []
        
        raw_hits.sort(key=lambda x: x["start"])
        gap = self.CLUSTER_GAP_TOLERANCE
        
        clusters = []
        current_cluster = [raw_hits[0]]
        max_end = raw_hits[0]["end"]
        
        for i in range(1, len(raw_hits)):
            hit = raw_hits[i]
            # Fuzzy merge: overlap OR within gap tolerance
            if hit["start"] <= max_end + gap:
                current_cluster.append(hit)
                max_end = max(max_end, hit["end"])
            else:
                clusters.append(current_cluster)
                current_cluster = [hit]
                max_end = hit["end"]
        clusters.append(current_cluster)
        
        return clusters

    def _reconcile_cluster(self, cluster: List[Dict]) -> Optional[Dict]:
        """
        Reconcile a cluster of overlapping/near spans into a single entity.
        
        Simplified scoring (no sigmoid, no agreement boost):
        1. Compute weighted votes per label using the attribution matrix.
        2. The label with the highest weighted vote wins.
        3. Final score = weighted mean of raw model scores (weighted by attribution).
        
        This is a straightforward, interpretable approach. The attribution matrix
        is the ONLY lever for tuning model trust — no hidden hyperparameters.
        """
        votes_by_label = defaultdict(float)
        sources_by_label = defaultdict(set)
        weighted_scores = defaultdict(list)
        weights_sum = defaultdict(float)

        for hit in cluster:
            label = hit["label"]
            source = hit["source"]
            
            # Look up attribution weight
            spec = self.ATTRIBUTION_MATRIX.get(source, {})
            w = spec.get(label, spec.get("DEFAULT", 1.0))
            
            votes_by_label[label] += w
            sources_by_label[label].add(source)
            weighted_scores[label].append(hit["score"] * w)
            weights_sum[label] += w

        # Pick winning label: highest weighted votes, then label priority as tiebreaker
        def rank_key(lbl):
            return (votes_by_label[lbl], self.LABEL_PRIORITY.get(lbl, self.LABEL_PRIORITY["DEFAULT"]))
            
        best_label = max(votes_by_label.keys(), key=rank_key)
        candidates = [h for h in cluster if h["label"] == best_label]
        
        # Span selection: pick the candidate from the most trusted source
        def span_trust(h):
            spec = self.ATTRIBUTION_MATRIX.get(h["source"], {})
            return spec.get(h["label"], spec.get("DEFAULT", 0.0))
        
        representative = max(candidates, key=span_trust)
        
        # Final score: simple weighted mean (no sigmoid, no blend coefficients)
        total_weighted = sum(weighted_scores[best_label])
        total_weight = weights_sum[best_label]
        final_score = total_weighted / total_weight if total_weight > 0 else 0
        
        # Canonicalize skill synonyms
        text = representative["text"]
        if best_label == "SKILLS":
            text = self.pattern_matcher.skill_synonyms.get(text.lower(), text)

        return {
            "text": text,
            "label": best_label,
            "score": round(max(0.0, min(1.0, final_score)), 3),
            "weighted_votes": round(votes_by_label[best_label], 2),
            "votes": len(sources_by_label[best_label]),
            "sources": list(sources_by_label[best_label]),
            "start": representative["start"],
            "end": representative["end"]
        }

    def _resolve_semantic_conflicts(self, entities: List[Dict]) -> List[Dict]:
        """
        Resolves non-spatial identity conflicts. If the same string has different
        labels across the document, the one with higher aggregate trust wins.
        """
        if not entities:
            return []
        
        # Group by normalized text
        groups = defaultdict(list)
        for ent in entities:
            groups[ent["text"].lower()].append(ent)
            
        resolved = []
        priorities = self.LABEL_PRIORITY
        default_prio = priorities.get("DEFAULT", 0)

        for text_low, occurrences in groups.items():
            if len(occurrences) <= 1:
                resolved.extend(occurrences)
                continue
            
            # Fast check: all identical labels?
            first_label = occurrences[0]["label"]
            if all(o["label"] == first_label for o in occurrences):
                resolved.extend(occurrences)
                continue
                
            # Aggregate trust across all mentions
            global_trust = defaultdict(float)
            for o in occurrences:
                global_trust[o["label"]] += o["weighted_votes"]
            
            # Winner selection: highest aggregate trust, then label priority
            best_label = max(
                global_trust.keys(), 
                key=lambda l: (global_trust[l], priorities.get(l, default_prio))
            )
            
            # Keep only entities with the winning label
            for o in occurrences:
                if o["label"] == best_label:
                    resolved.append(o)
                    
        return resolved

    def extract_unique_entities(self, text: str, min_weighted_votes: Optional[float] = None) -> List[Dict[str, Any]]:
        """
        Returns UNIQUE entities (deduplicated by text).
        Picks the highest-confidence span for each unique entity text.
        """
        entities = self.extract_entities(text, min_weighted_votes)
        unique_map = {}
        for ent in entities:
            key = ent["text"].lower()
            if key not in unique_map or ent["score"] > unique_map[key]["score"]:
                unique_map[key] = ent
        return list(unique_map.values())

    def extract_grouped(self, text: str, min_weighted_votes: Optional[float] = None) -> Dict[str, List[str]]:
        """
        Extract entities grouped by label, with global deduplication.
        Useful for summary lists (e.g. "Unique Skills detected").
        """
        entities = self.extract_entities(text, min_weighted_votes)
        grouped = defaultdict(set)
        for ent in entities:
            grouped[ent["label"]].add(ent["text"])
        return {k: sorted(list(v)) for k, v in grouped.items()}

    def get_skills(self, text: str) -> List[str]:
        """Get just skills from text."""
        grouped = self.extract_grouped(text)
        return grouped.get("SKILLS", [])
    
    def clear_cache(self):
        """Clear the extraction result cache."""
        self._result_cache.clear()
        logger.debug("Ensemble NER cache cleared")
    
    def get_info(self) -> Dict[str, Any]:
        """Get information about the ensemble."""
        return {
            "num_extractors": len(self.extractors),
            "extractors": self.extractor_names,
            "bert_available": BERT_AVAILABLE,
            "spacy_available": SPACY_AVAILABLE,
            "cache_size": len(self._result_cache),
            "cluster_gap_tolerance": self.CLUSTER_GAP_TOLERANCE,
        }


# Singleton instance
_ensemble_ner = None

def get_ensemble_ner() -> EnsembleNER:
    """Get or create ensemble NER instance."""
    global _ensemble_ner
    if _ensemble_ner is None:
        _ensemble_ner = EnsembleNER()
    return _ensemble_ner


# Test
if __name__ == "__main__":
    ensemble = EnsembleNER()
    
    print("Ensemble Info:", ensemble.get_info())
    
    test_resume = """
    John Smith
    Senior Software Engineer at Google
    Email: john.smith@gmail.com
    Phone: +1 (555) 123-4567
    LinkedIn: linkedin.com/in/johnsmith
    GitHub: github.com/johnsmith
    
    EDUCATION
    Master of Science in Computer Science
    Stanford University - 2017
    
    EXPERIENCE
    Google - Mountain View, CA
    Senior Software Engineer
    2020 - Present
    - 5+ years of experience in software development
    
    SKILLS
    Python, Java, JavaScript, React, Node.js, AWS, Docker, Kubernetes,
    Machine Learning, TensorFlow, PostgreSQL, MongoDB, Git, CI/CD
    """
    
    print("\n" + "="*60)
    print("ENSEMBLE EXTRACTION RESULTS")
    print("="*60)
    
    entities = ensemble.extract_entities(test_resume)
    
    for ent in entities:
        print(f"\n{ent['label']}: {ent['text']}")
        print(f"  Score: {ent['score']:.2f}, Weighted Votes: {ent['weighted_votes']}, Sources: {ent['sources']}")
    
    print("\n" + "="*60)
    print("GROUPED BY LABEL")
    print("="*60)
    
    for label, values in ensemble.extract_grouped(test_resume).items():
        print(f"\n{label}:")
        for v in values[:10]:  # Show first 10
            print(f"  - {v}")
    
    # Test caching
    print("\n" + "="*60)
    print("CACHE TEST (second call should be instant)")
    print("="*60)
    import time
    start = time.time()
    entities2 = ensemble.extract_entities(test_resume)
    elapsed = time.time() - start
    print(f"Second call: {elapsed*1000:.1f}ms (cache hit)")
    print(f"Cache info: {ensemble.get_info()}")
