from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "mysql+pymysql://surplusreach:change-me@localhost:3306/surplusreach"
    jwt_secret: str = "development-only-change-me"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 720

    # Google Maps (server side is used for geocoding only; the browser key lives in frontend/.env)
    google_maps_api_key: str = ""

    # Gemini assistant. gemini-2.5-flash was retired on 1 Dec 2026, so default to its successor.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    # Other free assistants (all optional). Auto mode tries Gemini, Groq, OpenRouter, then Ollama.
    ai_provider: str = "auto"
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    openrouter_api_key: str = ""
    openrouter_model: str = "meta-llama/llama-3.3-70b-instruct:free"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = ""  # set e.g. llama3.2 after `ollama pull llama3.2` to enable

    # Administrator account created on first start if it does not exist. Change the password after first sign-in.
    default_admin_name: str = "Admin123"
    default_admin_email: str = "admin123@surplusreach.com"
    default_admin_password: str = "admin123"
    max_admins: int = 2

    # Firebase Authentication. Only the project id is needed to verify ID tokens.
    firebase_project_id: str = ""

    # Web Push (VAPID) keys. Configure these on the server to enable phone notifications.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@surplusreach.com"

    cors_origins: str = "http://localhost:5173"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
