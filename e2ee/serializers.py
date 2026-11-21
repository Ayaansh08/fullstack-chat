from rest_framework import serializers
from e2ee.models import UserPublicKey


class UserPublicKeySerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)

    class Meta:
        model = UserPublicKey
        fields = ('username', 'public_key', 'key_version', 'created_at', 'updated_at')
        read_only_fields = ('username', 'created_at', 'updated_at')

    def validate_public_key(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError("Public key cannot be empty.")
        return value.strip()
