from django.db import models
from django.contrib.auth.models import User


class UserPublicKey(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='e2ee_public_key')
    public_key = models.TextField(help_text='JWK or base64 encoded public key')
    key_version = models.IntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"UserPublicKey for {self.user.username} (v{self.key_version})"
