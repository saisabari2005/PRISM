/**
 * Resume Analyzer - Main Application
 * Orchestrates all components and handles user interactions
 */

class ResumeAnalyzerApp {
    constructor() {
        this.currentFile = null;
        this.resumeText = null;
    }

    /**
     * Initialize the application
     */
    async init() {
        console.log('🚀 Resume Analyzer initializing...');

        // Initialize UI
        ui.init();
        ui.loadTheme();

        // Setup event listeners
        this.setupEventListeners();

        // Check API health
        const isHealthy = await api.checkHealth();
        if (!isHealthy) {
            console.warn('⚠️ API server is not running. Please start the backend.');
        } else {
            console.log('✅ API server is healthy');
        }

        console.log('✅ Resume Analyzer ready!');
    }

    /**
     * Setup all event listeners
     */
    setupEventListeners() {
        // File upload - click
        ui.elements.uploadZone.addEventListener('click', () => {
            ui.elements.fileInput.click();
        });

        // File upload - file selected
        ui.elements.fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                this.handleFileSelect(e.target.files[0]);
            }
        });

        // File upload - drag and drop
        ui.elements.uploadZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            ui.elements.uploadZone.classList.add('drag-over');
        });

        ui.elements.uploadZone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            ui.elements.uploadZone.classList.remove('drag-over');
        });

        ui.elements.uploadZone.addEventListener('drop', (e) => {
            e.preventDefault();
            ui.elements.uploadZone.classList.remove('drag-over');

            if (e.dataTransfer.files.length > 0) {
                this.handleFileSelect(e.dataTransfer.files[0]);
            }
        });

        // Remove file button
        ui.elements.removeFile.addEventListener('click', (e) => {
            e.stopPropagation();
            this.currentFile = null;
            this.resumeText = null;
            ui.hideFilePreview();
        });

        // Analyze button
        ui.elements.analyzeBtn.addEventListener('click', () => {
            this.handleAnalyze();
        });

        // Analyze another button
        ui.elements.analyzeAnotherBtn.addEventListener('click', () => {
            this.currentFile = null;
            this.resumeText = null;
            ui.showUploadSection();
        });

        // Theme toggle
        ui.elements.themeToggle.addEventListener('click', () => {
            ui.toggleTheme();
        });

        // Help button
        document.getElementById('helpBtn').addEventListener('click', () => {
            this.showHelp();
        });
    }

    /**
     * Handle file selection
     * @param {File} file - Selected file
     */
    handleFileSelect(file) {
        // Validate file type
        const validTypes = [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/msword',
            'text/plain'
        ];

        const validExtensions = ['.pdf', '.docx', '.doc', '.txt'];
        const extension = '.' + file.name.split('.').pop().toLowerCase();

        if (!validTypes.includes(file.type) && !validExtensions.includes(extension)) {
            ui.showError('Invalid file type. Please upload a PDF, DOCX, or TXT file.');
            return;
        }

        // Validate file size (10MB max)
        if (file.size > 10 * 1024 * 1024) {
            ui.showError('File too large. Maximum size is 10MB.');
            return;
        }

        this.currentFile = file;
        ui.showFilePreview(file);
    }

    /**
     * Handle analyze button click
     */
    async handleAnalyze() {
        if (!this.currentFile) {
            ui.showError('Please upload a resume first.');
            return;
        }

        try {
            // Show loading
            ui.showLoading('Uploading resume...');

            // Upload and extract text
            const uploadResult = await api.uploadResume(this.currentFile);
            this.resumeText = uploadResult.text_content;

            console.log(`📄 Extracted ${uploadResult.word_count} words from resume`);

            // Update loading message
            ui.showLoading('Analyzing with AI...');

            // Get job description (optional)
            const jobDescription = ui.elements.jobDescription.value.trim() || null;

            // Analyze resume
            const analysisResult = await api.analyzeResume(this.resumeText, jobDescription);

            console.log('📊 Analysis complete:', analysisResult);

            // Hide loading
            ui.hideLoading();

            // Render results
            ui.renderResults(analysisResult);

            // Show results section
            ui.showResultsSection();

        } catch (error) {
            ui.hideLoading();

            // Check if it's a connection error
            if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
                ui.showError('Cannot connect to the server. Please make sure the backend is running on http://localhost:8000');
            } else {
                ui.showError(error.message);
            }
        }
    }

    /**
     * Show help modal/information
     */
    showHelp() {
        const helpText = `
📄 Resume Analyzer - Help

How to use:
1. Upload your resume (PDF, DOCX, or TXT)
2. Optionally paste a job description for accurate matching
3. Click "Analyze Resume"
4. Review your scores, skill gaps, and recommendations

Scores explained:
• Overall Score: General resume quality (0-100)
• Job Match: How well your resume matches the job (0-100%)
• ATS Pass Estimate: Estimated probability of passing ATS filters (varies by vendor)

Tips for better results:
• Use a clean, well-formatted resume
• Include specific skills and achievements
• Paste the full job description for accurate matching

Need help? Contact support@resumeanalyzer.com
        `;

        alert(helpText);
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    const app = new ResumeAnalyzerApp();
    app.init();
});
