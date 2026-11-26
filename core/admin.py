from django.contrib import admin
from django.utils.html import format_html
from core.models import MessageModel


@admin.register(MessageModel)
class MessageModelAdmin(admin.ModelAdmin):
    readonly_fields = ('timestamp', 'ciphertext', 'iv', 'key_version', 'is_encrypted')
    search_fields = ('id', 'user__username', 'recipient__username')
    list_display = ('id', 'user', 'recipient', 'timestamp', 'encrypted_status', 'ciphertext_preview')
    list_display_links = ('id',)
    list_filter = ('is_encrypted', 'timestamp', 'user', 'recipient')
    date_hierarchy = 'timestamp'
    exclude = ('body',)  # Never display plaintext in admin

    def encrypted_status(self, obj):
        return obj.is_encrypted
    encrypted_status.boolean = True
    encrypted_status.short_description = "Encrypted"

    def ciphertext_preview(self, obj):
        if obj.ciphertext:
            preview = obj.ciphertext[:40] + ('...' if len(obj.ciphertext) > 40 else '')
            return format_html('<code>{}</code>', preview)
        return "-"
    ciphertext_preview.short_description = "Ciphertext (Truncated)"

