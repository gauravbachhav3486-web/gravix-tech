from django.urls import path
from accounts.views import (
    DemoLoginView,
    LoginView,
    LogoutView,
    MeView,
    OTPRequestView,
    OTPVerifyView,
    RegisterView,
)

urlpatterns = [
    path('register/', RegisterView.as_view(), name='auth-register'),
    path('login/', LoginView.as_view(), name='auth-login'),
    path('demo-login/', DemoLoginView.as_view(), name='auth-demo-login'),
    path('me/', MeView.as_view(), name='auth-me'),
    path('logout/', LogoutView.as_view(), name='auth-logout'),
    path('otp/request/', OTPRequestView.as_view(), name='auth-otp-request'),
    path('otp/verify/', OTPVerifyView.as_view(), name='auth-otp-verify'),
]
