const API = "http://localhost:5000/api/auth";

// helper
function showMsg(text) {
  document.getElementById("msg").innerText = text;
}

/* =====================
   REGISTER
===================== */
async function register() {
  const nameValue = document.getElementById("name").value.trim();
  const emailValue = document.getElementById("email").value.trim();
  const passwordValue = document.getElementById("password").value.trim();

  if (!nameValue || !emailValue || !passwordValue) {
    showMsg("All fields are required");
    return;
  }

  const res = await fetch(`${API}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: nameValue,
      email: emailValue,
      password: passwordValue,
    }),
  });

  const data = await res.json();
  showMsg(data.message);

  if (data.success) {
    window.location.href = "verify.html";
  }
}

/* =====================
   VERIFY OTP
===================== */
async function verifyOtp() {
  const emailValue = document.getElementById("email").value.trim();
  const otpValue = document.getElementById("otp").value.trim();

  if (!emailValue || !otpValue) {
    showMsg("Email and OTP required");
    return;
  }

  const res = await fetch(`${API}/verify-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: emailValue,
      otp: otpValue,
    }),
  });

  const data = await res.json();
  showMsg(data.message);

  if (data.success) {
    window.location.href = "login.html";
  }
}

/* =====================
   LOGIN
===================== */
async function login() {
  const emailValue = document.getElementById("email").value.trim();
  const passwordValue = document.getElementById("password").value.trim();

  if (!emailValue || !passwordValue) {
    showMsg("Email and password required");
    return;
  }

  const res = await fetch(`${API}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      email: emailValue,
      password: passwordValue,
    }),
  });

  const data = await res.json();
  showMsg(data.message);
}

/* =====================
   FORGOT PASSWORD
===================== */
async function forgotPassword() {
  const emailValue = document.getElementById("email").value.trim();

  if (!emailValue) {
    showMsg("Email required");
    return;
  }

  const res = await fetch(`${API}/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: emailValue }),
  });

  const data = await res.json();
  showMsg(data.message);
}

/* =====================
   RESET PASSWORD
===================== */
async function resetPassword() {
  const emailValue = document.getElementById("email").value.trim();
  const resetOtp = document.getElementById("otp").value.trim();
  const newPasswordValue = document.getElementById("newPassword").value.trim();

  if (!emailValue || !resetOtp || !newPasswordValue) {
    showMsg("All fields required");
    return;
  }

  const res = await fetch(`${API}/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: emailValue,
      otp: resetOtp,
      newPassword: newPasswordValue,
    }),
  });

  const data = await res.json();
  showMsg(data.message);
}
