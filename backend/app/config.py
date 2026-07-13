import json
import os
import boto3
from functools import lru_cache
from pydantic_settings import BaseSettings


def _load_secret(secret_name: str) -> dict:
    client = boto3.client("secretsmanager", region_name=os.getenv("AWS_REGION", "us-east-1"))
    response = client.get_secret_value(SecretId=secret_name)
    return json.loads(response["SecretString"])


class Settings(BaseSettings):
    # Loaded from AWS Secrets Manager in production, env vars in dev
    database_url: str = ""
    secret_key: str = "dev-secret-change-in-production"
    anthropic_api_key: str = ""

    aws_secret_name: str = ""
    aws_region: str = "us-east-1"
    environment: str = "development"

    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"

    def model_post_init(self, __context):
        if self.aws_secret_name and self.environment == "production":
            try:
                secrets = _load_secret(self.aws_secret_name)
                object.__setattr__(self, "database_url", secrets.get("DATABASE_URL", self.database_url))
                object.__setattr__(self, "secret_key", secrets.get("SECRET_KEY", self.secret_key))
                object.__setattr__(self, "anthropic_api_key", secrets.get("ANTHROPIC_API_KEY", self.anthropic_api_key))
            except Exception as e:
                print(f"Warning: could not load from Secrets Manager: {e}")


@lru_cache
def get_settings() -> Settings:
    return Settings()
