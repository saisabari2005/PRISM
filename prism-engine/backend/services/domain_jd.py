"""
Prism Engine — Domain to Job Description Mapper
Maps each of the supported domains to a rich, descriptive job description string.
This JD is sent to the Resume Analyzer so the scoring is domain-specific.
It is also sent to the Interview Agent as the job_title/context.

Domain IDs must match the domain_id field in the DynamoDB Domains table
(e.g., 'aiml', 'da', 'cloud', 'devops', 'cbs', 'fullstack').
"""

DOMAIN_JD_MAP = {
    "aiml": """
We are looking for a Machine Learning / AI Engineer with strong expertise in:
- Machine Learning algorithms (supervised, unsupervised, reinforcement learning)
- Deep Learning frameworks: PyTorch, TensorFlow, Keras
- Natural Language Processing (NLP), LLMs, Transformers (BERT, GPT)
- Computer Vision: CNNs, OpenCV, image classification, object detection
- MLOps: model deployment, monitoring, MLflow, Kubeflow, Docker
- Data preprocessing with Pandas, NumPy, Scikit-learn
- Statistical modeling, hypothesis testing, probability
- Python programming (primary), familiarity with R or Julia a plus
- Cloud ML services: AWS SageMaker, GCP Vertex AI, Azure ML
- Version control with Git, experiment tracking
""",

    "da": """
We are looking for a Data Analyst / Business Intelligence Engineer with expertise in:
- SQL (advanced queries, window functions, CTEs, query optimization)
- Python for data analysis: Pandas, NumPy, Matplotlib, Seaborn, Plotly
- Business Intelligence tools: Power BI, Tableau, Looker, Google Data Studio
- Excel (pivot tables, VLOOKUP, advanced formulas, dashboards)
- Statistical analysis: descriptive statistics, regression, A/B testing
- ETL/ELT pipelines: Airflow, dbt, Spark
- Data warehousing: Snowflake, BigQuery, Redshift
- Data storytelling and executive presentation skills
- Database management: PostgreSQL, MySQL
- Understanding of business KPIs, funnel analysis, cohort analysis
""",

    "cloud": """
We are looking for a Cloud Engineer / Solutions Architect with expertise in:
- Amazon Web Services (AWS): EC2, S3, RDS, Lambda, VPC, IAM, EKS, CloudFormation
- Google Cloud Platform (GCP): Compute Engine, Cloud Storage, BigQuery, GKE, Cloud Functions
- Microsoft Azure: Virtual Machines, Azure Blob, AKS, Azure Functions, ARM templates
- Infrastructure as Code (IaC): Terraform, Pulumi, AWS CDK
- Serverless architecture and event-driven design
- Networking: VPC design, subnets, routing, load balancers, CDN, DNS
- Cloud security: IAM policies, secrets management, WAF, Shield
- High availability and disaster recovery design
- Cost optimization and cloud billing analysis
- Cloud certifications: AWS Solutions Architect, GCP Professional Cloud Architect, Azure Administrator
""",

    "devops": """
We are looking for a DevOps Engineer / Site Reliability Engineer (SRE) with expertise in:
- CI/CD pipelines: Jenkins, GitHub Actions, GitLab CI, CircleCI, ArgoCD
- Containerization: Docker, Docker Compose, container registries (ECR, GCR)
- Container orchestration: Kubernetes (K8s), Helm charts, service mesh (Istio)
- Infrastructure as Code: Terraform, Ansible, Puppet, Chef
- Linux/Unix system administration, shell scripting (Bash, Python)
- Monitoring and observability: Prometheus, Grafana, ELK stack, Datadog, PagerDuty
- Version control: Git, GitOps workflows, branching strategies
- Cloud platforms: AWS, GCP, Azure
- Networking: DNS, load balancing, firewalls, VPNs
- Incident management, on-call rotations, post-mortem culture
""",

    "cbs": """
We are looking for a Cybersecurity Engineer / Analyst with expertise in:
- Network security: firewalls, IDS/IPS, VPNs, network traffic analysis
- Penetration testing and ethical hacking: Metasploit, Burp Suite, Nmap, Kali Linux
- Security Information and Event Management (SIEM): Splunk, IBM QRadar, Microsoft Sentinel
- Vulnerability assessment and management
- OWASP Top 10, web application security, API security
- Cryptography: encryption algorithms, PKI, TLS/SSL, hashing
- Identity and Access Management (IAM), Zero Trust architecture
- Incident response and digital forensics
- Compliance frameworks: ISO 27001, SOC 2, GDPR, HIPAA, NIST
- Cloud security (AWS Security Hub, GCP Security Command Center)
- Malware analysis and reverse engineering basics
- Certifications: CEH, OSCP, CISSP, CompTIA Security+
""",

    "fullstack": """
We are looking for a Software Development Engineer (SDE) with expertise in:
- Data Structures and Algorithms (DSA): arrays, trees, graphs, dynamic programming, complexity analysis
- Object-Oriented Programming (OOP): SOLID principles, design patterns (Factory, Singleton, Observer, etc.)
- System Design: scalable architecture, microservices, load balancing, caching, database design
- Backend development: REST APIs, GraphQL, WebSockets, authentication (JWT, OAuth2)
- Programming languages: Python, Java, JavaScript/TypeScript, C++ (at least 2 proficiently)
- Databases: SQL (PostgreSQL, MySQL) and NoSQL (MongoDB, Redis, Cassandra)
- Version control: Git, code review best practices, branching strategies
- Testing: unit tests, integration tests, TDD, test frameworks (pytest, JUnit)
- Web frameworks: FastAPI, Django, Spring Boot, Node.js/Express (as applicable)
- Cloud basics: Docker, basic AWS/GCP, serverless functions
- Agile/Scrum methodology, JIRA, technical documentation
""",
}


def get_jd_for_domain(domain: str) -> str:
    """
    Return the Job Description string for the given domain_id.
    Falls back to fullstack/Software Development JD if domain is unknown.
    """
    return DOMAIN_JD_MAP.get(domain, DOMAIN_JD_MAP["fullstack"])


def get_all_domains() -> list:
    """Sync fallback: return domain IDs derived from the JD map.
    Prefer using store.get_domain_ids_from_db() for live validation.
    """
    return list(DOMAIN_JD_MAP.keys())
