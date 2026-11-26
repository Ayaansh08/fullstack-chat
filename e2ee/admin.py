from django.contrib import admin
from django.utils.html import format_html
from e2ee.models import UserPublicKey


@admin.register(UserPublicKey)
class UserPublicKeyAdmin(admin.ModelAdmin):
    list_display = ('user', 'key_version', 'key_snippet', 'created_at')
    readonly_fields = ('user', 'public_key', 'created_at', 'key_version')
    search_fields = ('user__username',)

    def key_snippet(self, obj):
        if obj.public_key:
            snippet = obj.public_key[:48] + '...' if len(obj.public_key) > 48 else obj.public_key
            return format_html('<code>{}</code>', snippet)
        return "-"
    key_snippet.short_description = "Public Key (JWK)"

    def has_add_permission(self, request):
        return False
