from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Safe default: deploys must explicitly select development to enable demo booking writes.
    app_env: str = "production"
    supabase_url: str = ""
    public_supabase_url: str = ""
    supabase_service_role_key: str = ""
    allowed_origins: str = "http://localhost:3000,http://localhost:8081"
    operator_access_key: str = ""
    payment_webhook_secret: str = ""
    qr_signing_secret: str = ""
    otp_provider: str = "dev"
    otp_webhook_url: str = ""
    otp_webhook_secret: str = ""
    telebirr_merchant_id: str = ""
    telebirr_app_key: str = ""

    model_config = SettingsConfigDict(
        # Keep production credentials in .env. A git-ignored .env.local can safely
        # override them when the local Supabase stack is running.
        env_file=(
            Path(__file__).resolve().parent.parent / ".env",
            Path(__file__).resolve().parent.parent / ".env.local",
        ),
        extra="ignore",
    )

    @property
    def origins(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]

    def validate_runtime_configuration(self) -> None:
        """Reject unsafe placeholders and local-only settings in production."""
        environment = self.app_env.strip().lower()
        if environment not in {"development", "test", "staging", "production"}:
            raise ValueError("APP_ENV must be development, test, staging, or production")
        if environment != "production":
            return

        problems: list[str] = []
        supabase = urlparse(self.supabase_url)
        if supabase.scheme != "https" or not supabase.netloc:
            problems.append("SUPABASE_URL must be an HTTPS URL")
        if not self.supabase_service_role_key or self.supabase_service_role_key.lower().startswith("replace-"):
            problems.append("SUPABASE_SERVICE_ROLE_KEY must be configured")
        if self.operator_access_key:
            problems.append("OPERATOR_ACCESS_KEY is a shared credential and must be unset in production")

        def is_weak_secret(value: str) -> bool:
            normalized = value.strip().lower()
            return (
                not normalized
                or normalized.startswith("replace-")
                or normalized.startswith("dev-")
                or normalized in {"changeme", "secret", "test-secret"}
                or len(value.strip()) < 16
            )

        if is_weak_secret(self.payment_webhook_secret):
            problems.append("PAYMENT_WEBHOOK_SECRET must be a strong non-default secret in production")
        if is_weak_secret(self.qr_signing_secret):
            problems.append("QR_SIGNING_SECRET must be a strong non-default secret in production")
        if self.otp_provider.strip().lower() == "dev":
            problems.append("OTP_PROVIDER cannot be 'dev' in production")

        def is_secure_origin(origin: str) -> bool:
            parsed = urlparse(origin)
            return (
                parsed.scheme == "https"
                and bool(parsed.hostname)
                and "*" not in parsed.hostname
                and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}
                and parsed.path in {"", "/"}
                and not parsed.username
                and not parsed.password
                and not parsed.query
                and not parsed.fragment
            )

        if not self.origins or any(not is_secure_origin(origin) for origin in self.origins):
            problems.append("ALLOWED_ORIGINS must contain only approved HTTPS origins")

        if problems:
            raise ValueError("Unsafe production configuration: " + "; ".join(problems))


@lru_cache
def get_settings() -> Settings:
    return Settings()
