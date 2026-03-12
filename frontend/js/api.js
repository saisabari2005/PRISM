/**
 * Resume Analyzer - API Client
 * Handles all communication with the Python FastAPI backend
 */

const API_BASE_URL = 'http://localhost:8000/api';

/**
 * API Client for Resume Analyzer
 */
const api = {
    /**
     * Upload a resume file and extract text
     * @param {File} file - The resume file to upload
     * @returns {Promise<Object>} - Upload response with extracted text
     */
    async uploadResume(file) {
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await fetch(`${API_BASE_URL}/upload`, {
                method: 'POST',
                body: formData,
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.detail || 'Upload failed');
            }

            return await response.json();
        } catch (error) {
            console.error('Upload error:', error);
            throw error;
        }
    },

    /**
     * Analyze resume text with optional job description
     * @param {string} resumeText - Extracted resume text
     * @param {string|null} jobDescription - Optional job description
     * @returns {Promise<Object>} - Analysis results
     */
    async analyzeResume(resumeText, jobDescription = null) {
        try {
            const response = await fetch(`${API_BASE_URL}/analyze`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    resume_text: resumeText,
                    job_description: jobDescription || null,
                }),
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.detail || 'Analysis failed');
            }

            return await response.json();
        } catch (error) {
            console.error('Analysis error:', error);
            throw error;
        }
    },

    /**
     * Get course recommendations for a skill
     * @param {string} skill - Skill name
     * @returns {Promise<Array>} - Course recommendations
     */
    async getCoursesForSkill(skill) {
        try {
            const response = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(skill)}`);

            if (!response.ok) {
                if (response.status === 404) {
                    return [];
                }
                const error = await response.json();
                throw new Error(error.detail || 'Failed to fetch courses');
            }

            return await response.json();
        } catch (error) {
            console.error('Courses error:', error);
            return [];
        }
    },

    /**
     * Generate learning path for multiple skills
     * @param {Array<string>} skills - List of skills
     * @param {number} maxWeeks - Maximum weeks in the path
     * @returns {Promise<Array>} - Learning path
     */
    async generateLearningPath(skills, maxWeeks = 8) {
        try {
            const response = await fetch(`${API_BASE_URL}/courses/learning-path?max_weeks=${maxWeeks}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(skills),
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.detail || 'Failed to generate learning path');
            }

            return await response.json();
        } catch (error) {
            console.error('Learning path error:', error);
            return [];
        }
    },

    /**
     * Check API health
     * @returns {Promise<boolean>} - True if API is healthy
     */
    async checkHealth() {
        try {
            const response = await fetch(`${API_BASE_URL.replace('/api', '')}/health`);
            return response.ok;
        } catch (error) {
            console.error('Health check failed:', error);
            return false;
        }
    },

    /**
     * Optimize resume for ATS systems
     * @param {string} resumeText - Original resume text
     * @param {string} jobDescription - Target job description (required)
     * @returns {Promise<Object>} - Optimized resume text
     */
    async optimizeResume(resumeText, jobDescription) {
        if (!jobDescription) {
            throw new Error('Job description is required for ATS optimization');
        }

        try {
            const response = await fetch(`${API_BASE_URL}/optimize`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    resume_text: resumeText,
                    job_description: jobDescription,
                }),
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.detail || 'Optimization failed');
            }

            return await response.json();
        } catch (error) {
            console.error('Optimization error:', error);
            throw error;
        }
    }
};

// Export for use in other files
window.api = api;
