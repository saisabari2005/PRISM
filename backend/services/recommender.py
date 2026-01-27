"""
Course Recommender Service
Provides personalized video course recommendations based on skill gaps
"""
import json
from pathlib import Path
from typing import List, Dict, Optional
from models.schemas import Course, LearningPath, Priority


class CourseRecommender:
    """Service for recommending courses based on skill gaps"""
    
    def __init__(self):
        self.courses_db = self._load_courses()
    
    def _load_courses(self) -> Dict[str, List[Dict]]:
        """Load courses database from JSON file"""
        courses_path = Path(__file__).parent.parent / "data" / "courses.json"
        
        if courses_path.exists():
            with open(courses_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                
                # Handle new nested structure with "courses" key
                if "courses" in data:
                    # Flatten the nested structure into skill -> courses mapping
                    flat_courses = {}
                    for category, skills in data["courses"].items():
                        if isinstance(skills, dict):
                            for skill_name, course_list in skills.items():
                                if isinstance(course_list, list):
                                    flat_courses[skill_name.lower()] = course_list
                    return flat_courses
                else:
                    return data
        
        # Return default courses if file doesn't exist
        return self._get_default_courses()
    
    def _get_default_courses(self) -> Dict[str, List[Dict]]:
        """Default course database"""
        return {
            "python": [
                {
                    "title": "Python for Everybody Specialization",
                    "platform": "Coursera",
                    "url": "https://www.coursera.org/specializations/python",
                    "duration": "8 months",
                    "level": "Beginner",
                    "rating": 4.8
                },
                {
                    "title": "Complete Python Developer",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/complete-python-developer-zero-to-mastery/",
                    "duration": "30 hours",
                    "level": "Beginner to Advanced",
                    "rating": 4.7
                }
            ],
            "javascript": [
                {
                    "title": "The Complete JavaScript Course",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/the-complete-javascript-course/",
                    "duration": "69 hours",
                    "level": "Beginner to Advanced",
                    "rating": 4.7
                }
            ],
            "react": [
                {
                    "title": "React - The Complete Guide",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/react-the-complete-guide-incl-redux/",
                    "duration": "48 hours",
                    "level": "Beginner to Advanced",
                    "rating": 4.7
                }
            ],
            "typescript": [
                {
                    "title": "Understanding TypeScript",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/understanding-typescript/",
                    "duration": "15 hours",
                    "level": "Intermediate",
                    "rating": 4.7
                }
            ],
            "docker": [
                {
                    "title": "Docker and Kubernetes: The Complete Guide",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/docker-and-kubernetes-the-complete-guide/",
                    "duration": "22 hours",
                    "level": "Beginner to Intermediate",
                    "rating": 4.7
                }
            ],
            "aws": [
                {
                    "title": "AWS Certified Solutions Architect",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/aws-certified-solutions-architect-associate-saa-c03/",
                    "duration": "27 hours",
                    "level": "Intermediate",
                    "rating": 4.7
                }
            ],
            "machine learning": [
                {
                    "title": "Machine Learning Specialization",
                    "platform": "Coursera",
                    "url": "https://www.coursera.org/specializations/machine-learning-introduction",
                    "duration": "3 months",
                    "level": "Beginner",
                    "rating": 4.9
                }
            ],
            "sql": [
                {
                    "title": "The Complete SQL Bootcamp",
                    "platform": "Udemy",
                    "url": "https://www.udemy.com/course/the-complete-sql-bootcamp/",
                    "duration": "9 hours",
                    "level": "Beginner",
                    "rating": 4.7
                }
            ],
            "leadership": [
                {
                    "title": "Leadership Skills",
                    "platform": "LinkedIn Learning",
                    "url": "https://www.linkedin.com/learning/paths/develop-your-leadership-skills",
                    "duration": "10 hours",
                    "level": "All Levels",
                    "rating": 4.6
                }
            ],
            "communication": [
                {
                    "title": "Communication Foundations",
                    "platform": "LinkedIn Learning",
                    "url": "https://www.linkedin.com/learning/communication-foundations",
                    "duration": "1 hour",
                    "level": "Beginner",
                    "rating": 4.7
                }
            ]
        }
    
    def get_recommendations(
        self, 
        missing_skills: List[str], 
        priorities: Optional[Dict[str, Priority]] = None
    ) -> List[Course]:
        """
        Get course recommendations for missing skills
        
        Args:
            missing_skills: List of skill names that need improvement
            priorities: Optional dict mapping skill to priority level
            
        Returns:
            List of Course objects sorted by priority
        """
        recommendations = []
        priorities = priorities or {}
        
        for skill in missing_skills:
            skill_lower = skill.lower().strip()
            
            # Find matching courses
            for skill_key, courses in self.courses_db.items():
                key_lower = skill_key.lower().strip()
                if skill_lower == key_lower or skill_lower in key_lower or key_lower in skill_lower:
                    for course_data in courses[:2]:  # Max 2 courses per skill
                        try:
                            # Convert rating to float if it's a string
                            rating = course_data.get("rating")
                            if isinstance(rating, str):
                                try:
                                    rating = float(rating)
                                except:
                                    rating = None
                            
                            course = Course(
                                title=course_data["title"],
                                platform=course_data["platform"],
                                url=course_data["url"],
                                duration=course_data.get("duration", "Self-paced"),
                                level=course_data.get("level", "All Levels"),
                                rating=rating,
                                skill=skill
                            )
                            recommendations.append(course)
                        except Exception as e:
                            print(f"Error creating course: {e}")
                            continue
                    break
        
        # Sort by priority (high first)
        priority_order = {Priority.HIGH: 0, Priority.MEDIUM: 1, Priority.LOW: 2}
        recommendations.sort(
            key=lambda c: priority_order.get(priorities.get(c.skill, Priority.MEDIUM), 1)
        )
        
        return recommendations
    
    def generate_learning_path(
        self, 
        recommendations: List[Course],
        max_weeks: int = 12
    ) -> List[LearningPath]:
        """
        Generate a detailed week-by-week learning path with actionable milestones
        
        Args:
            recommendations: List of recommended courses
            max_weeks: Maximum number of weeks in the path
            
        Returns:
            List of LearningPath entries with specific goals
        """
        learning_path = []
        week = 1
        
        # Skill-specific practice projects and outcomes
        skill_projects = {
            "python": {
                "practice": "Build a CLI tool or data analysis script using pandas. Create a GitHub repo with README.",
                "outcome": "Add 'Python - Data Analysis & Scripting' to skills. Link GitHub project in resume."
            },
            "javascript": {
                "practice": "Build an interactive web app (todo list, weather app). Deploy on Netlify/Vercel.",
                "outcome": "Add 'JavaScript ES6+' to skills. Include deployed project URL in portfolio section."
            },
            "react": {
                "practice": "Build a full React app with hooks, routing, and API integration. Deploy live.",
                "outcome": "Add 'React.js - Component Architecture' to skills. Feature in Projects section with metrics."
            },
            "node.js": {
                "practice": "Create a REST API with Express, JWT auth, and MongoDB. Document with Swagger.",
                "outcome": "Add 'Node.js/Express - Backend Development' to skills. Link API documentation."
            },
            "docker": {
                "practice": "Containerize an existing project with Docker Compose. Push to Docker Hub.",
                "outcome": "Add 'Docker - Container Orchestration' to skills. Mention containerization experience."
            },
            "aws": {
                "practice": "Deploy an app using EC2, S3, and RDS. Set up CI/CD with CodePipeline.",
                "outcome": "Add 'AWS Cloud Services' to skills. List specific services used (EC2, S3, Lambda)."
            },
            "kubernetes": {
                "practice": "Deploy a microservices app on Kubernetes. Configure scaling and monitoring.",
                "outcome": "Add 'Kubernetes - Container Orchestration' to skills. Include cluster management experience."
            },
            "sql": {
                "practice": "Design and optimize a database schema. Write complex queries with joins and indexes.",
                "outcome": "Add 'SQL - Database Design & Optimization' to skills. Mention specific DBMS experience."
            },
            "mongodb": {
                "practice": "Build a CRUD application with MongoDB Atlas. Implement aggregation pipelines.",
                "outcome": "Add 'MongoDB - NoSQL Database' to skills. Include data modeling experience."
            },
            "machine learning": {
                "practice": "Complete an end-to-end ML project: data collection, model training, deployment on Hugging Face.",
                "outcome": "Add 'Machine Learning - Model Development' to skills. Link Kaggle profile or ML project."
            },
            "typescript": {
                "practice": "Convert an existing JS project to TypeScript. Add strict type checking.",
                "outcome": "Add 'TypeScript - Type-Safe Development' to skills. Feature typed project in portfolio."
            },
            "git": {
                "practice": "Master branching strategies (GitFlow), rebasing, and CI/CD integration.",
                "outcome": "Add 'Git - Version Control & Collaboration' to skills. Show GitHub contribution graph."
            },
            "ci/cd": {
                "practice": "Set up automated testing and deployment pipeline using GitHub Actions or Jenkins.",
                "outcome": "Add 'CI/CD - DevOps Automation' to skills. Document pipeline in project README."
            }
        }
        
        # Default templates for skills not in the dictionary
        default_project = {
            "practice": "Complete hands-on projects and exercises. Build a portfolio piece demonstrating this skill.",
            "outcome": "Add this skill to your resume with specific examples of implementation."
        }
        
        # Group courses by skill to avoid duplicates
        seen_skills = set()
        unique_courses = []
        for course in recommendations:
            skill_lower = course.skill.lower()
            if skill_lower not in seen_skills:
                seen_skills.add(skill_lower)
                unique_courses.append(course)
        
        for course in unique_courses[:6]:  # Max 6 skills in learning path
            # Estimate weeks based on duration
            duration_str = course.duration.lower()
            
            if "month" in duration_str:
                weeks_needed = 4
            elif "hour" in duration_str:
                try:
                    hours = int(''.join(filter(str.isdigit, duration_str.split()[0])))
                    weeks_needed = max(1, min(4, hours // 8))  # 8 hours study per week
                except:
                    weeks_needed = 2
            elif "week" in duration_str:
                try:
                    weeks_needed = int(''.join(filter(str.isdigit, duration_str.split()[0])))
                except:
                    weeks_needed = 2
            else:
                weeks_needed = 2
            
            # Get skill-specific or default project
            skill_lower = course.skill.lower()
            project_info = skill_projects.get(skill_lower, default_project)
            
            # Format week range
            if weeks_needed > 1:
                week_label = f"Week {week}-{week + weeks_needed - 1}"
            else:
                week_label = f"Week {week}"
            
            path_entry = LearningPath(
                week=week_label,
                skill=course.skill,
                duration=f"{course.duration} (~{weeks_needed * 8} hrs study)",
                course=course.title,
                practice=project_info["practice"],
                outcome=project_info["outcome"]
            )
            
            learning_path.append(path_entry)
            week += weeks_needed
            
            if week > max_weeks:
                break
        
        return learning_path


# Singleton instance
course_recommender = CourseRecommender()

def get_course_recommender() -> CourseRecommender:
    """Get course recommender instance"""
    return course_recommender
