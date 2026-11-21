from django.urls import path
from e2ee import views

urlpatterns = [
    path('public-key/', views.OwnPublicKeyView.as_view(), name='e2ee-own-public-key'),
    path('public-key/<str:username>/', views.UserPublicKeyDetailView.as_view(), name='e2ee-user-public-key'),
]
