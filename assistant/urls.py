from django.urls import path
from . import views

urlpatterns = [
    path('', views.home, name='home'),
    path('api/process/', views.process_message, name='process_message'),
    path('api/history/', views.get_history, name='get_history'),
    path('api/clear/', views.clear_history, name='clear_history'),
    path('api/health/', views.health_check, name='health_check'),
]
