from django.urls import re_path
from core import consumers

websocket_urlpatterns = [
    re_path(r'^ws$', consumers.ChatConsumer),
    re_path(r'^ws/$', consumers.ChatConsumer),
    re_path(r'^ws/(?P<target>[^/]+)/?$', consumers.ChatConsumer),
]
