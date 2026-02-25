"""
Skill Taxonomy & Intelligent Matching System
=============================================

Handles:
1. SYNONYMS: "React.js" = "ReactJS" = "React"
2. HIERARCHY: "PyTorch" → "Deep Learning" → "Machine Learning"
3. TOOL-CONCEPT: "TensorFlow" is a tool for "Deep Learning"
4. SKILL LEVELS: "ML Engineer" requires ["Python", "ML", "Deep Learning"]

This replaces shallow keyword matching with semantic skill understanding.
"""

from typing import Dict, List, Set, Tuple, Optional
from dataclasses import dataclass, field
from enum import Enum


class SkillRelationType(Enum):
    """Type of relationship between skills"""
    SYNONYM = "synonym"           # Identical skill, different name
    PARENT = "parent"             # Broader category
    CHILD = "child"               # More specific skill
    TOOL_FOR = "tool_for"         # Tool that implements concept
    REQUIRES = "requires"         # Prerequisite skill
    RELATED = "related"           # Related but distinct


@dataclass
class SkillNode:
    """A skill with its relationships"""
    canonical_name: str           # Normalized name (lowercase)
    display_name: str             # User-friendly name
    category: str                 # technical, soft, tool, etc.
    
    synonyms: Set[str] = field(default_factory=set)
    parents: Set[str] = field(default_factory=set)      # Skills this implies
    children: Set[str] = field(default_factory=set)     # More specific versions
    tools: Set[str] = field(default_factory=set)        # Tools for this concept
    prerequisites: Set[str] = field(default_factory=set)
    related: Set[str] = field(default_factory=set)


class SkillTaxonomy:
    """
    Comprehensive skill knowledge graph
    
    Features:
    - Synonym resolution
    - Hierarchical skill matching
    - Tool-to-concept inference
    - Job role skill requirements
    """
    
    def __init__(self):
        self.skills: Dict[str, SkillNode] = {}
        self.synonym_map: Dict[str, str] = {}  # synonym -> canonical
        self._build_taxonomy()
    
    def _add_skill(self, canonical: str, display: str, category: str,
                   synonyms: List[str] = None,
                   parents: List[str] = None,
                   children: List[str] = None,
                   tools: List[str] = None,
                   prerequisites: List[str] = None,
                   related: List[str] = None):
        """Add a skill to the taxonomy"""
        node = SkillNode(
            canonical_name=canonical,
            display_name=display,
            category=category,
            synonyms=set(synonyms or []),
            parents=set(parents or []),
            children=set(children or []),
            tools=set(tools or []),
            prerequisites=set(prerequisites or []),
            related=set(related or [])
        )
        
        self.skills[canonical] = node
        
        # Build synonym lookup
        self.synonym_map[canonical] = canonical
        for syn in (synonyms or []):
            self.synonym_map[syn.lower()] = canonical
    
    def _build_taxonomy(self):
        """Build the complete skill taxonomy"""
        
        # ==================== PROGRAMMING LANGUAGES ====================
        self._add_skill("python", "Python", "programming_language",
            synonyms=["python3", "python 3", "py"],
            parents=["programming"],
            related=["data science", "machine learning", "backend"])
        
        self._add_skill("javascript", "JavaScript", "programming_language",
            synonyms=["js", "ecmascript", "es6", "es2015", "es2020"],
            parents=["programming", "web development"],
            related=["frontend", "nodejs"])
        
        self._add_skill("typescript", "TypeScript", "programming_language",
            synonyms=["ts"],
            parents=["javascript", "programming"],
            prerequisites=["javascript"])
        
        self._add_skill("java", "Java", "programming_language",
            synonyms=["java8", "java11", "java17", "jdk", "jvm"],
            parents=["programming"],
            related=["spring", "backend"])
        
        self._add_skill("c++", "C++", "programming_language",
            synonyms=["cpp", "c plus plus", "cplusplus"],
            parents=["programming"],
            related=["systems programming"])
        
        self._add_skill("c#", "C#", "programming_language",
            synonyms=["csharp", "c sharp", "dotnet", ".net"],
            parents=["programming"])
        
        self._add_skill("go", "Go", "programming_language",
            synonyms=["golang"],
            parents=["programming"],
            related=["backend", "cloud"])
        
        self._add_skill("rust", "Rust", "programming_language",
            parents=["programming", "systems programming"])
        
        self._add_skill("sql", "SQL", "programming_language",
            synonyms=["structured query language"],
            parents=["database"],
            related=["data analysis"])
        
        # ==================== MACHINE LEARNING & AI ====================
        self._add_skill("machine learning", "Machine Learning", "concept",
            synonyms=["ml", "machine-learning"],
            parents=["artificial intelligence", "data science"],
            children=["deep learning", "supervised learning", "unsupervised learning"],
            tools=["scikit-learn", "tensorflow", "pytorch", "keras"],
            prerequisites=["python", "statistics", "linear algebra"])
        
        self._add_skill("deep learning", "Deep Learning", "concept",
            synonyms=["dl", "neural networks", "neural network", "nn"],
            parents=["machine learning"],
            children=["cnn", "rnn", "transformer", "nlp", "computer vision"],
            tools=["tensorflow", "pytorch", "keras"],
            prerequisites=["machine learning", "python"])
        
        self._add_skill("nlp", "Natural Language Processing", "concept",
            synonyms=["natural language processing", "text processing", "text analytics"],
            parents=["deep learning", "machine learning"],
            tools=["transformers", "spacy", "nltk", "huggingface"],
            related=["llm"])
        
        self._add_skill("computer vision", "Computer Vision", "concept",
            synonyms=["cv", "image processing", "image recognition"],
            parents=["deep learning", "machine learning"],
            tools=["opencv", "pytorch", "tensorflow"])
        
        self._add_skill("llm", "Large Language Models", "concept",
            synonyms=["large language model", "generative ai", "gen ai", "genai"],
            parents=["nlp", "deep learning"],
            tools=["openai", "huggingface", "langchain"],
            related=["prompt engineering"])
        
        # ==================== ML TOOLS/FRAMEWORKS ====================
        self._add_skill("pytorch", "PyTorch", "framework",
            synonyms=["torch"],
            parents=["deep learning", "machine learning"],
            prerequisites=["python", "deep learning"])
        
        self._add_skill("tensorflow", "TensorFlow", "framework",
            synonyms=["tf", "tensor flow"],
            parents=["deep learning", "machine learning"],
            prerequisites=["python", "deep learning"])
        
        self._add_skill("keras", "Keras", "framework",
            parents=["deep learning", "tensorflow"],
            prerequisites=["python", "deep learning"])
        
        self._add_skill("scikit-learn", "Scikit-learn", "framework",
            synonyms=["sklearn", "scikit learn"],
            parents=["machine learning"],
            prerequisites=["python"])
        
        self._add_skill("huggingface", "Hugging Face", "framework",
            synonyms=["hugging face", "transformers", "hf"],
            parents=["nlp", "llm"],
            prerequisites=["python", "deep learning"])
        
        self._add_skill("langchain", "LangChain", "framework",
            parents=["llm"],
            prerequisites=["python"])
        
        # ==================== WEB FRAMEWORKS ====================
        self._add_skill("react", "React", "framework",
            synonyms=["reactjs", "react.js", "react js"],
            parents=["frontend", "javascript"],
            prerequisites=["javascript", "html", "css"],
            related=["redux", "next.js"])
        
        self._add_skill("angular", "Angular", "framework",
            synonyms=["angularjs", "angular.js"],
            parents=["frontend", "typescript"],
            prerequisites=["typescript", "javascript"])
        
        self._add_skill("vue", "Vue.js", "framework",
            synonyms=["vue.js", "vuejs", "vue js"],
            parents=["frontend", "javascript"],
            prerequisites=["javascript"])
        
        self._add_skill("next.js", "Next.js", "framework",
            synonyms=["nextjs", "next js", "next"],
            parents=["react", "frontend"],
            prerequisites=["react", "nodejs"])
        
        self._add_skill("nodejs", "Node.js", "framework",
            synonyms=["node", "node.js", "express", "expressjs"],
            parents=["backend", "javascript"],
            prerequisites=["javascript"])
        
        self._add_skill("django", "Django", "framework",
            parents=["backend", "python"],
            prerequisites=["python"])
        
        self._add_skill("flask", "Flask", "framework",
            parents=["backend", "python"],
            prerequisites=["python"])
        
        self._add_skill("fastapi", "FastAPI", "framework",
            synonyms=["fast api"],
            parents=["backend", "python"],
            prerequisites=["python"])
        
        self._add_skill("spring", "Spring", "framework",
            synonyms=["spring boot", "springboot", "spring framework"],
            parents=["backend", "java"],
            prerequisites=["java"])
        
        # ==================== CLOUD & DEVOPS ====================
        self._add_skill("aws", "AWS", "cloud",
            synonyms=["amazon web services", "amazon aws"],
            children=["ec2", "s3", "lambda", "ecs", "eks"],
            parents=["cloud computing"])
        
        self._add_skill("azure", "Azure", "cloud",
            synonyms=["microsoft azure", "ms azure"],
            parents=["cloud computing"])
        
        self._add_skill("gcp", "Google Cloud", "cloud",
            synonyms=["google cloud platform", "google cloud", "gcloud"],
            parents=["cloud computing"])
        
        self._add_skill("docker", "Docker", "devops",
            synonyms=["containerization", "containers"],
            parents=["devops"],
            related=["kubernetes"])
        
        self._add_skill("kubernetes", "Kubernetes", "devops",
            synonyms=["k8s", "kube"],
            parents=["devops", "container orchestration"],
            prerequisites=["docker"])
        
        self._add_skill("ci/cd", "CI/CD", "devops",
            synonyms=["cicd", "continuous integration", "continuous deployment", 
                     "jenkins", "github actions", "gitlab ci"],
            parents=["devops"])
        
        self._add_skill("terraform", "Terraform", "devops",
            synonyms=["infrastructure as code", "iac"],
            parents=["devops", "cloud computing"])
        
        # ==================== DATABASES ====================
        self._add_skill("postgresql", "PostgreSQL", "database",
            synonyms=["postgres", "psql"],
            parents=["sql", "relational database"])
        
        self._add_skill("mysql", "MySQL", "database",
            parents=["sql", "relational database"])
        
        self._add_skill("mongodb", "MongoDB", "database",
            synonyms=["mongo"],
            parents=["nosql", "database"])
        
        self._add_skill("redis", "Redis", "database",
            parents=["nosql", "caching"])
        
        # ==================== DATA ENGINEERING ====================
        self._add_skill("spark", "Apache Spark", "framework",
            synonyms=["pyspark", "apache spark"],
            parents=["big data", "data engineering"],
            prerequisites=["python", "sql"])
        
        self._add_skill("kafka", "Apache Kafka", "framework",
            synonyms=["apache kafka"],
            parents=["streaming", "data engineering"])
        
        self._add_skill("airflow", "Apache Airflow", "framework",
            synonyms=["apache airflow"],
            parents=["data engineering", "workflow orchestration"],
            prerequisites=["python"])
        
        # ==================== CONCEPTS ====================
        self._add_skill("frontend", "Frontend Development", "concept",
            synonyms=["front-end", "front end", "ui development"],
            children=["react", "angular", "vue"],
            prerequisites=["html", "css", "javascript"])
        
        self._add_skill("backend", "Backend Development", "concept",
            synonyms=["back-end", "back end", "server-side"],
            children=["nodejs", "django", "spring"],
            related=["api", "database"])
        
        self._add_skill("full stack", "Full Stack Development", "concept",
            synonyms=["fullstack", "full-stack"],
            prerequisites=["frontend", "backend"])
        
        self._add_skill("data science", "Data Science", "concept",
            synonyms=["data analysis", "data analytics"],
            children=["machine learning", "statistics"],
            prerequisites=["python", "sql", "statistics"])
        
        self._add_skill("devops", "DevOps", "concept",
            synonyms=["dev ops"],
            children=["docker", "kubernetes", "ci/cd"],
            related=["cloud computing"])
        
        # ==================== SOFT SKILLS ====================
        self._add_skill("leadership", "Leadership", "soft_skill",
            synonyms=["team leadership", "team lead", "leading teams"],
            related=["management", "communication"])
        
        self._add_skill("communication", "Communication", "soft_skill",
            synonyms=["written communication", "verbal communication"],
            related=["presentation", "collaboration"])
        
        self._add_skill("problem solving", "Problem Solving", "soft_skill",
            synonyms=["problem-solving", "analytical thinking", "critical thinking"])
        
        self._add_skill("agile", "Agile", "methodology",
            synonyms=["agile methodology", "scrum", "kanban", "sprint"],
            related=["project management"])
        
        # ==================== JOB ROLES ====================
        self._add_skill("ml engineer", "ML Engineer", "role",
            synonyms=["machine learning engineer", "mle"],
            prerequisites=["python", "machine learning", "deep learning", "mlops"])
        
        self._add_skill("data scientist", "Data Scientist", "role",
            prerequisites=["python", "machine learning", "statistics", "sql"])
        
        self._add_skill("data engineer", "Data Engineer", "role",
            prerequisites=["python", "sql", "spark", "airflow"])
        
        self._add_skill("software engineer", "Software Engineer", "role",
            synonyms=["swe", "software developer", "developer"],
            prerequisites=["programming", "data structures", "algorithms"])
        
        self._add_skill("frontend developer", "Frontend Developer", "role",
            prerequisites=["javascript", "react", "html", "css"])
        
        self._add_skill("backend developer", "Backend Developer", "role",
            prerequisites=["python", "nodejs", "sql", "api"])
    
    def normalize(self, skill_name: str) -> str:
        """Normalize a skill name to its canonical form"""
        normalized = skill_name.lower().strip()
        return self.synonym_map.get(normalized, normalized)
    
    def get_skill(self, skill_name: str) -> Optional[SkillNode]:
        """Get skill node by name (handles synonyms)"""
        canonical = self.normalize(skill_name)
        return self.skills.get(canonical)
    
    def get_all_synonyms(self, skill_name: str) -> Set[str]:
        """Get all synonyms for a skill"""
        skill = self.get_skill(skill_name)
        if skill:
            return skill.synonyms | {skill.canonical_name}
        return {skill_name.lower()}
    
    def get_implied_skills(self, skill_name: str, depth: int = 2) -> Set[str]:
        """
        Get all skills implied by having this skill
        
        Example: "PyTorch" implies "Deep Learning" implies "Machine Learning"
        """
        implied = set()
        skill = self.get_skill(skill_name)
        
        if not skill:
            return implied
        
        # Add direct parents
        for parent in skill.parents:
            implied.add(parent)
            if depth > 1:
                implied.update(self.get_implied_skills(parent, depth - 1))
        
        return implied
    
    def get_related_skills(self, skill_name: str) -> Set[str]:
        """Get skills related to this one"""
        skill = self.get_skill(skill_name)
        if skill:
            return skill.related | skill.children | skill.tools
        return set()
    
    def skills_match(self, resume_skill: str, jd_skill: str) -> Tuple[bool, float, str]:
        """
        Check if a resume skill matches a JD requirement
        
        Returns:
            (matches, confidence, match_type)
            - matches: True if skills match
            - confidence: 0.0-1.0 match strength
            - match_type: "exact", "synonym", "hierarchy", "tool", "related"
        """
        rs = self.normalize(resume_skill)
        js = self.normalize(jd_skill)
        
        # Exact match
        if rs == js:
            return (True, 1.0, "exact")
        
        # Synonym match
        rs_synonyms = self.get_all_synonyms(resume_skill)
        js_synonyms = self.get_all_synonyms(jd_skill)
        if rs_synonyms & js_synonyms:
            return (True, 0.95, "synonym")
        
        # Resume skill implies JD skill (hierarchy)
        rs_implied = self.get_implied_skills(resume_skill)
        if js in rs_implied:
            return (True, 0.85, "hierarchy")
        
        # Resume skill is a tool for JD concept
        rs_skill = self.get_skill(resume_skill)
        if rs_skill and js in rs_skill.parents:
            return (True, 0.80, "tool_for_concept")
        
        # JD skill is more specific than resume skill
        js_implied = self.get_implied_skills(jd_skill)
        if rs in js_implied:
            return (True, 0.60, "partial")  # Resume is broader
        
        # Related skills
        rs_related = self.get_related_skills(resume_skill)
        if js in rs_related:
            return (True, 0.50, "related")
        
        return (False, 0.0, "none")
    
    def match_skills_comprehensive(
        self, 
        resume_skills: List[str], 
        jd_skills: List[Dict]
    ) -> Dict:
        """
        Comprehensive skill matching with hierarchy and synonyms
        
        Args:
            resume_skills: List of skills from resume
            jd_skills: List of {"name": str, "priority": str} from JD
        
        Returns:
            Detailed matching results
        """
        results = {
            "matched_mandatory": [],
            "matched_optional": [],
            "missing_mandatory": [],
            "missing_optional": [],
            "match_details": [],
            "implied_matches": [],
            "partial_matches": []
        }
        
        # Normalize resume skills
        resume_normalized = {self.normalize(s): s for s in resume_skills}
        
        for jd_skill in jd_skills:
            jd_name = jd_skill.get("name", "")
            jd_priority = jd_skill.get("priority", "optional")
            jd_normalized = self.normalize(jd_name)
            
            best_match = None
            best_confidence = 0.0
            best_type = "none"
            
            # Check against all resume skills
            for rs_normalized, rs_original in resume_normalized.items():
                matches, confidence, match_type = self.skills_match(rs_original, jd_name)
                
                if matches and confidence > best_confidence:
                    best_match = rs_original
                    best_confidence = confidence
                    best_type = match_type
            
            # Record result
            is_mandatory = jd_priority == "mandatory"
            
            if best_match:
                detail = {
                    "jd_skill": jd_name,
                    "resume_skill": best_match,
                    "match_type": best_type,
                    "confidence": best_confidence,
                    "priority": jd_priority
                }
                results["match_details"].append(detail)
                
                if best_confidence >= 0.80:
                    # Strong match
                    if is_mandatory:
                        results["matched_mandatory"].append(jd_name)
                    else:
                        results["matched_optional"].append(jd_name)
                elif best_confidence >= 0.50:
                    # Partial/implied match
                    results["implied_matches"].append(detail)
                    if is_mandatory:
                        results["matched_mandatory"].append(jd_name)  # Still counts
                    else:
                        results["matched_optional"].append(jd_name)
                else:
                    results["partial_matches"].append(detail)
            else:
                # No match found
                if is_mandatory:
                    results["missing_mandatory"].append(jd_name)
                else:
                    results["missing_optional"].append(jd_name)
        
        # Calculate overall match rate
        total_mandatory = len(results["matched_mandatory"]) + len(results["missing_mandatory"])
        results["mandatory_match_rate"] = (
            len(results["matched_mandatory"]) / total_mandatory 
            if total_mandatory > 0 else 1.0
        )
        
        return results
    
    def get_role_requirements(self, role_name: str) -> List[str]:
        """Get skill requirements for a job role"""
        skill = self.get_skill(role_name)
        if skill:
            return list(skill.prerequisites)
        return []


# Singleton instance
_taxonomy = None

def get_skill_taxonomy() -> SkillTaxonomy:
    """Get or create skill taxonomy singleton"""
    global _taxonomy
    if _taxonomy is None:
        _taxonomy = SkillTaxonomy()
    return _taxonomy
