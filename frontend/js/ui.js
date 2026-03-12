/**
 * Resume Analyzer - UI Rendering Functions
 * Handles all DOM manipulation and UI updates
 */

const ui = {
    // Element references
    elements: {
        uploadZone: null,
        fileInput: null,
        filePreview: null,
        fileName: null,
        fileSize: null,
        removeFile: null,
        jobDescription: null,
        analyzeBtn: null,
        uploadSection: null,
        resultsSection: null,
        loadingOverlay: null,
        themeToggle: null,
        analyzeAnotherBtn: null,
        // Score elements
        overallScore: null,
        overallCircle: null,
        matchScore: null,
        matchCircle: null,
        atsScore: null,
        atsCircle: null,
        // Results elements
        matchedSkills: null,
        missingSkills: null,
        improvementsList: null,
        analysisSummary: null,
        coursesList: null,
        learningPath: null,
    },

    /**
     * Initialize UI element references
     */
    init() {
        // Cache element references
        this.elements.uploadZone = document.getElementById('uploadZone');
        this.elements.fileInput = document.getElementById('fileInput');
        this.elements.filePreview = document.getElementById('filePreview');
        this.elements.fileName = document.getElementById('fileName');
        this.elements.fileSize = document.getElementById('fileSize');
        this.elements.removeFile = document.getElementById('removeFile');
        this.elements.jobDescription = document.getElementById('jobDescription');
        this.elements.analyzeBtn = document.getElementById('analyzeBtn');
        this.elements.uploadSection = document.getElementById('uploadSection');
        this.elements.resultsSection = document.getElementById('resultsSection');
        this.elements.loadingOverlay = document.getElementById('loadingOverlay');
        this.elements.themeToggle = document.getElementById('themeToggle');
        this.elements.analyzeAnotherBtn = document.getElementById('analyzeAnotherBtn');

        // Score elements
        this.elements.overallScore = document.getElementById('overallScore');
        this.elements.overallCircle = document.getElementById('overallCircle');
        this.elements.matchScore = document.getElementById('matchScore');
        this.elements.matchCircle = document.getElementById('matchCircle');
        this.elements.atsScore = document.getElementById('atsScore');
        this.elements.atsCircle = document.getElementById('atsCircle');

        // Results elements
        this.elements.matchedSkills = document.getElementById('matchedSkills');
        this.elements.missingSkills = document.getElementById('missingSkills');
        this.elements.improvementsList = document.getElementById('improvementsList');
        this.elements.analysisSummary = document.getElementById('analysisSummary');
        this.elements.coursesList = document.getElementById('coursesList');
        this.elements.learningPath = document.getElementById('learningPath');
    },

    /**
     * Show loading overlay
     * @param {string} message - Loading message
     */
    showLoading(message = 'Analyzing your resume...') {
        const loadingText = this.elements.loadingOverlay.querySelector('.loading-text');
        if (loadingText) {
            loadingText.textContent = message;
        }
        this.elements.loadingOverlay.classList.remove('hidden');
    },

    /**
     * Hide loading overlay
     */
    hideLoading() {
        this.elements.loadingOverlay.classList.add('hidden');
    },

    /**
     * Show file preview
     * @param {File} file - The uploaded file
     */
    showFilePreview(file) {
        this.elements.fileName.textContent = file.name;
        this.elements.fileSize.textContent = this.formatFileSize(file.size);
        this.elements.filePreview.classList.remove('hidden');
        this.elements.uploadZone.classList.add('has-file');
        this.elements.analyzeBtn.disabled = false;
    },

    /**
     * Hide file preview and reset upload zone
     */
    hideFilePreview() {
        this.elements.filePreview.classList.add('hidden');
        this.elements.uploadZone.classList.remove('has-file');
        this.elements.analyzeBtn.disabled = true;
        this.elements.fileInput.value = '';
    },

    /**
     * Format file size to human readable format
     * @param {number} bytes - File size in bytes
     * @returns {string} - Formatted file size
     */
    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    },

    /**
     * Show upload section and hide results
     */
    showUploadSection() {
        this.elements.resultsSection.classList.remove('active');
        this.elements.uploadSection.style.display = 'block';
        this.hideFilePreview();
        this.elements.jobDescription.value = '';
    },

    /**
     * Show results section and hide upload
     */
    showResultsSection() {
        this.elements.uploadSection.style.display = 'none';
        this.elements.resultsSection.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    /**
     * Animate score circle
     * @param {HTMLElement} circle - SVG circle element
     * @param {number} score - Score value
     * @param {number} maxScore - Maximum score value (default 100)
     */
    animateScore(circle, score, maxScore = 100) {
        const circumference = 326.7; // 2 * PI * 52 (radius)
        const percentage = (score / maxScore) * 100; // Normalize to 0-100%
        const offset = circumference - (percentage / 100) * circumference;

        // Animate after a short delay
        setTimeout(() => {
            circle.style.strokeDashoffset = offset;
        }, 100);
    },

    /**
     * Render all scores
     * @param {Object} scores - Score summary object
     */
    renderScores(scores) {
        // ✅ Backend returns: overall_score (0-1000), job_match (0-100), ats_score (0-100)
        // Display and animate with correct scales

        // Overall score (0-1000)
        this.elements.overallScore.textContent = scores.overall_score;
        this.animateScore(this.elements.overallCircle, scores.overall_score, 1000); // Max = 1000

        // Job match (0-100%)
        this.elements.matchScore.textContent = scores.job_match_percentage + '%';
        this.animateScore(this.elements.matchCircle, scores.job_match_percentage, 100); // Max = 100

        // ATS compatibility estimate (0-100, probabilistic)
        this.elements.atsScore.textContent = scores.ats_score;
        this.animateScore(this.elements.atsCircle, scores.ats_score, 100); // Max = 100

        // Show probability range if available
        const atsRange = document.getElementById('atsRange');
        if (atsRange && scores.pass_probability) {
            const prob = scores.pass_probability;
            atsRange.textContent = `~${prob.estimate_percent}% pass chance (${prob.range_low}–${prob.range_high}%)`;
        } else if (atsRange) {
            atsRange.textContent = 'Estimate varies by ATS vendor';
        }
    },

    /**
     * Render skill tags
     * @param {Array} skills - Array of skill objects
     * @param {Array} skillGaps - Array of skill gap objects
     */
    renderSkills(skills, skillGaps) {
        // Clear existing
        this.elements.matchedSkills.innerHTML = '';
        this.elements.missingSkills.innerHTML = '';

        // Get all matched and missing skills
        const matchedSet = new Set();
        const missingSet = new Set();

        // From extracted skills
        skills.forEach(skill => {
            if (skill.matched) {
                matchedSet.add(skill.name);
            }
        });

        // From skill gaps
        skillGaps.forEach(gap => {
            gap.matched_skills.forEach(s => matchedSet.add(s));
            gap.missing_skills.forEach(s => missingSet.add(s));
        });

        // Render matched skills
        matchedSet.forEach(skill => {
            this.elements.matchedSkills.appendChild(
                this.createSkillTag(skill, 'matched')
            );
        });

        // Render missing skills
        missingSet.forEach(skill => {
            this.elements.missingSkills.appendChild(
                this.createSkillTag(skill, 'missing')
            );
        });

        // Show empty state if needed
        if (matchedSet.size === 0) {
            this.elements.matchedSkills.innerHTML = '<span class="text-muted">No matched skills found</span>';
        }
        if (missingSet.size === 0) {
            this.elements.missingSkills.innerHTML = '<span class="text-muted">No skill gaps detected</span>';
        }
    },

    /**
     * Create a skill tag element
     * @param {string} name - Skill name
     * @param {string} type - Tag type (matched/missing/neutral)
     * @returns {HTMLElement} - Skill tag element
     */
    createSkillTag(name, type) {
        const tag = document.createElement('span');
        tag.className = `skill-tag ${type}`;

        const icon = type === 'matched' ? '✓' : type === 'missing' ? '✗' : '';
        tag.innerHTML = icon ? `<span class="skill-tag-icon">${icon}</span>${name}` : name;

        return tag;
    },

    /**
     * Render improvement suggestions
     * @param {Array} improvements - Array of improvement objects
     */
    renderImprovements(improvements) {
        this.elements.improvementsList.innerHTML = '';

        if (improvements.length === 0) {
            this.elements.improvementsList.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state-icon">✨</div>
                    <p class="empty-state-title">Looking good!</p>
                    <p class="empty-state-text">No major improvements needed</p>
                </div>
            `;
            return;
        }

        improvements.forEach(item => {
            const el = document.createElement('div');
            el.className = `improvement-item ${item.priority}`;
            el.innerHTML = `
                <div class="improvement-icon">
                    ${item.priority === 'high' ? '🔴' : item.priority === 'medium' ? '🟡' : '🟢'}
                </div>
                <div class="improvement-content">
                    <div class="improvement-issue">${item.issue}</div>
                    <div class="improvement-suggestion">${item.suggestion}</div>
                </div>
            `;
            this.elements.improvementsList.appendChild(el);
        });
    },

    /**
     * Render analysis summary
     * @param {Object|string} summary - Summary object or text
     * @param {string} summaryText - Fallback summary text
     */
    renderSummary(summary, summaryText = null) {
        // If summary is a detailed object, render structured view
        if (summary && typeof summary === 'object') {
            this.elements.analysisSummary.innerHTML = `
                <div class="detailed-summary">
                    <!-- Verdict -->
                    <div class="summary-section verdict">
                        <div class="summary-header">
                            <span class="summary-icon">⚖️</span>
                            <span class="summary-label">VERDICT</span>
                        </div>
                        <p class="summary-content">${summary.verdict || 'N/A'}</p>
                    </div>

                    <!-- ATS Compatibility -->
                    <div class="summary-section ats">
                        <div class="summary-header">
                            <span class="summary-icon">🤖</span>
                            <span class="summary-label">ATS COMPATIBILITY</span>
                        </div>
                        <p class="summary-content">${summary.ats_compatibility || 'N/A'}</p>
                    </div>

                    <!-- Strengths -->
                    <div class="summary-section strengths">
                        <div class="summary-header">
                            <span class="summary-icon">💪</span>
                            <span class="summary-label">TOP STRENGTHS</span>
                        </div>
                        <p class="summary-content">${summary.strengths || 'N/A'}</p>
                    </div>

                    <!-- Critical Gaps -->
                    <div class="summary-section gaps">
                        <div class="summary-header">
                            <span class="summary-icon">🚨</span>
                            <span class="summary-label">CRITICAL GAPS</span>
                        </div>
                        <p class="summary-content">${summary.critical_gaps || 'N/A'}</p>
                    </div>

                    <!-- Competition -->
                    <div class="summary-section competition">
                        <div class="summary-header">
                            <span class="summary-icon">📊</span>
                            <span class="summary-label">COMPETITIVE ANALYSIS</span>
                        </div>
                        <p class="summary-content">${summary.competition || 'N/A'}</p>
                    </div>

                    <!-- Timeline -->
                    <div class="summary-section timeline">
                        <div class="summary-header">
                            <span class="summary-icon">⏰</span>
                            <span class="summary-label">TIME TO BECOME COMPETITIVE</span>
                        </div>
                        <p class="summary-content">${summary.timeline || 'N/A'}</p>
                    </div>

                    <!-- Next Steps -->
                    <div class="summary-section next-steps">
                        <div class="summary-header">
                            <span class="summary-icon">🎯</span>
                            <span class="summary-label">IMMEDIATE ACTION ITEMS</span>
                        </div>
                        <p class="summary-content">${summary.next_steps || 'N/A'}</p>
                    </div>

                    <!-- Bottom Line -->
                    <div class="summary-section bottom-line">
                        <div class="summary-header">
                            <span class="summary-icon">💡</span>
                            <span class="summary-label">BOTTOM LINE</span>
                        </div>
                        <p class="summary-content bold">${summary.bottom_line || 'N/A'}</p>
                    </div>
                </div>
            `;
        } else {
            // Fallback to simple text
            this.elements.analysisSummary.textContent = summaryText || summary || 'Analysis complete.';
        }
    },

    /**
     * Render course recommendations
     * @param {Array} courses - Array of course objects
     */
    renderCourses(courses) {
        this.elements.coursesList.innerHTML = '';

        if (courses.length === 0) {
            this.elements.coursesList.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state-icon">📚</div>
                    <p class="empty-state-text">No courses to recommend</p>
                </div>
            `;
            return;
        }

        courses.slice(0, 5).forEach(course => {
            const el = document.createElement('a');
            el.href = course.url;
            el.target = '_blank';
            el.rel = 'noopener noreferrer';
            el.className = 'course-card';
            el.innerHTML = `
                <div class="course-platform-icon">
                    ${this.getPlatformIcon(course.platform)}
                </div>
                <div class="course-info">
                    <div class="course-title">${course.title}</div>
                    <div class="course-meta">
                        <span class="course-meta-item">📍 ${course.platform}</span>
                        <span class="course-meta-item">⏱️ ${course.duration}</span>
                        ${course.rating ? `<span class="course-meta-item">⭐ ${course.rating}</span>` : ''}
                    </div>
                    <span class="course-skill-badge">${course.skill}</span>
                </div>
            `;
            this.elements.coursesList.appendChild(el);
        });
    },

    /**
     * Get platform icon based on platform name
     * @param {string} platform - Platform name
     * @returns {string} - Emoji icon
     */
    getPlatformIcon(platform) {
        const icons = {
            'coursera': '🎓',
            'udemy': '📹',
            'linkedin learning': '💼',
            'youtube': '▶️',
            'aws training': '☁️',
        };
        return icons[platform.toLowerCase()] || '📚';
    },

    /**
     * Render learning path
     * @param {Array} path - Array of learning path items
     */
    renderLearningPath(path) {
        this.elements.learningPath.innerHTML = '';

        if (path.length === 0) {
            this.elements.learningPath.innerHTML = `
                <div class="empty-state">
                    <div class="empty-state-icon">🗓️</div>
                    <p class="empty-state-text">No learning path generated</p>
                </div>
            `;
            return;
        }

        path.slice(0, 4).forEach(item => {
            const el = document.createElement('div');
            el.className = 'path-item';
            el.innerHTML = `
                <div class="path-dot"></div>
                <div class="path-week">${item.week}</div>
                <div class="path-content">
                    <div class="path-skill">${item.skill}</div>
                    <div class="path-details">
                        📖 ${item.course}<br>
                        ⏱️ ${item.duration}<br>
                        ✅ ${item.outcome}
                    </div>
                </div>
            `;
            this.elements.learningPath.appendChild(el);
        });
    },

    /**
     * Render all analysis results
     * @param {Object} results - Complete analysis results
     */
    renderResults(results) {
        this.renderScores(results.scores);
        this.renderSkills(results.extracted_skills, results.skill_gaps);
        this.renderImprovements(results.improvements);
        this.renderSummary(results.summary, results.summary_text);
        this.renderCourses(results.course_recommendations);
        this.renderLearningPath(results.learning_path);
    },

    /**
     * Toggle theme between dark and light
     */
    toggleTheme() {
        const html = document.documentElement;
        const currentTheme = html.getAttribute('data-theme') || 'dark';
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

        html.setAttribute('data-theme', newTheme);
        this.elements.themeToggle.textContent = newTheme === 'dark' ? '🌙' : '☀️';

        // Save preference
        localStorage.setItem('theme', newTheme);
    },

    /**
     * Load saved theme preference
     */
    loadTheme() {
        const savedTheme = localStorage.getItem('theme') || 'dark';
        document.documentElement.setAttribute('data-theme', savedTheme);
        this.elements.themeToggle.textContent = savedTheme === 'dark' ? '🌙' : '☀️';
    },

    /**
     * Show error message
     * @param {string} message - Error message
     */
    showError(message) {
        alert(`Error: ${message}`);
    }
};

// Export for use in other files
window.ui = ui;
