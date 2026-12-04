# Copy this file to config.local.ps1 and fill in your own values.
# Never commit config.local.ps1 or a real API key.
$env:NLP_AGENT_API_KEY = ""
$env:NLP_AGENT_BASE_URL = "https://api.deepseek.com"
$env:NLP_AGENT_MODEL = "deepseek-chat"
$env:NLP_INVITE_CODE = "change-this-invite-code"
$env:NLP_MAX_USERS = "12"
$env:NLP_ADMIN_USERNAMES = "teacher_admin" # Comma-separated bootstrap accounts promoted to admin.
$env:NLP_TEACHER_USERNAMES = "course_teacher" # Comma-separated bootstrap accounts allowed to view student progress and manage class tasks and the course catalog.
$env:NLP_AGENT_DAILY_LIMIT = "40"
$env:NLP_COOKIE_SECURE = "false" # Set to true when serving over HTTPS.
