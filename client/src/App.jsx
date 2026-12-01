import React, { useState, useEffect, useRef } from "react";

const API_URL = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:8800/api`;

const CATEGORIES = [
  "💻 Tech Help",
  "🎤 Speech Coach",
  "🛒 Online Order",
  "🏠 Practical Advice",
  "📚 Study & Review",
];

const DURATIONS = [
  { mins: 15, label: "15 Minutes → 10 Coins" },
  { mins: 30, label: "30 Minutes → 20 Coins" },
  { mins: 60, label: "1 Hour → 40 Coins" },
  { mins: 120, label: "2 Hours → 80 Coins" },
  { mins: 240, label: "4 Hours → 160 Coins" },
  { mins: 360, label: "6 Hours (Max) → 240 Coins" },
];

function JitsiEmbed({ taskId, userName }) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!window.JitsiMeetExternalAPI || !containerRef.current) return;

    const api = new window.JitsiMeetExternalAPI("meet.jit.si", {
      roomName: `Kairomint_Session_${taskId}`,
      width: "100%",
      height: 440,
      parentNode: containerRef.current,
      userInfo: { displayName: userName },
      configOverwrite: {
        startWithAudioMuted: false,
        startWithVideoMuted: false,
        disableDeepLinking: true,
      },
      interfaceConfigOverwrite: {
        TOOLBAR_BUTTONS: ["microphone", "camera", "desktop", "chat", "tileview", "hangup"],
      },
    });

    return () => api.dispose();
  }, [taskId, userName]);

  return <div ref={containerRef} className="jitsi-frame" />;
}

export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("kairomint_user");
    return saved ? JSON.parse(saved) : null;
  });

  // Auth states
  const [isRegister, setIsRegister] = useState(false);
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: "",
    skills: "",
    roleTag: "Student",
  });

  // App states
  const [activeTab, setActiveTab] = useState("feed");
  const [tasks, setTasks] = useState([]);
  const [members, setMembers] = useState([]);
  const [activeCallTask, setActiveCallTask] = useState(null);
  const [ratingGiven, setRatingGiven] = useState(5);
  const [toast, setToast] = useState("");

  // Post task states
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [complianceAgreed, setComplianceAgreed] = useState(false);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const refreshData = async (currentUserId) => {
    try {
      const [tasksRes, usersRes] = await Promise.all([
        fetch(`${API_URL}/tasks`),
        fetch(`${API_URL}/users`),
      ]);
      if (tasksRes.ok) setTasks(await tasksRes.json());
      if (usersRes.ok) setMembers(await usersRes.json());

      if (currentUserId) {
        const meRes = await fetch(`${API_URL}/users/${currentUserId}`);
        if (meRes.ok) {
          const freshUser = await meRes.json();
          setUser(freshUser);
          localStorage.setItem("kairomint_user", JSON.stringify(freshUser));
        }
      }
    } catch (err) {
      console.error("Sync error:", err);
    }
  };

  useEffect(() => {
    if (user) {
      refreshData(user._id);
      const interval = setInterval(() => refreshData(user._id), 6000);
      return () => clearInterval(interval);
    }
  }, [user?._id]);

  // Auth submit
  const handleAuth = async (e) => {
    e.preventDefault();
    const endpoint = isRegister ? "/auth/register" : "/auth/login";
    try {
      const res = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authForm),
      });
      const data = await res.json();
      if (!res.ok) return showToast(data.error || "Authentication failed");

      setUser(data);
      localStorage.setItem("kairomint_user", JSON.stringify(data));
      showToast(isRegister ? "Welcome! 100 Kairo Coins credited." : `Welcome back, ${data.name}!`);
    } catch {
      showToast("Cannot reach server. Is backend running on port 8800?");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("kairomint_user");
    setUser(null);
  };

  const handleDailyBonus = async () => {
    const res = await fetch(`${API_URL}/users/${user._id}/daily-bonus`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) return showToast(data.error);
    showToast(data.message);
    refreshData(user._id);
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_URL}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        category,
        durationMinutes,
        userId: user._id,
        complianceAgreed,
      }),
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error);

    setTitle("");
    setDescription("");
    setComplianceAgreed(false);
    showToast(`Errand posted! ${data.coinReward} coins locked in escrow.`);
    refreshData(user._id);
  };

  const handleAcceptTask = async (task) => {
    const res = await fetch(`${API_URL}/tasks/${task._id}/accept`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ helperId: user._id }),
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error);

    showToast(data.message);
    await refreshData(user._id);
    setActiveCallTask({ ...task, status: "in-progress", acceptedBy: user._id, acceptedByName: user.name });
  };

  const handleCompleteTask = async (taskId) => {
    const res = await fetch(`${API_URL}/tasks/${taskId}/complete`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ratingGiven }),
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error);

    showToast(data.message);
    setActiveCallTask(null);
    refreshData(user._id);
  };

  const handleFlagTask = async (taskId) => {
    const res = await fetch(`${API_URL}/tasks/${taskId}/flag`, { method: "POST" });
    const data = await res.json();
    showToast(data.message);
    refreshData(user._id);
  };

  const handleCancelTask = async (taskId) => {
    if (!window.confirm("Cancel this open errand and refund your escrowed Kairo Coins?")) return;
    try {
      const res = await fetch(`${API_URL}/tasks/${taskId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user._id }),
      });
      const data = await res.json();
      if (!res.ok) return showToast(data.error || "Could not cancel task");
      showToast(data.message);
      refreshData(user._id);
    } catch {
      showToast("Failed to cancel task. Please try again.");
    }
  };

  // AUTH VIEW
  if (!user) {
    return (
      <div className="auth-wrapper">
        {toast && <div className="toast">{toast}</div>}
        <div className="auth-card">
          <div style={{ textAlign: "center", marginBottom: 20 }}>
            <div style={{ fontSize: "2rem" }}>⏳</div>
            <h1 style={{ color: "#0f172a", fontSize: "1.7rem", fontWeight: 800 }}>KAIROMINT</h1>
            <p style={{ color: "#475569", fontSize: "0.95rem" }}>
              Turning quality, meaningful time into currency.
            </p>
          </div>

          <form onSubmit={handleAuth}>
            {isRegister && (
              <>
                <div className="form-group">
                  <label>Full Name</label>
                  <input
                    className="form-control"
                    placeholder="e.g., Alex Sharma"
                    value={authForm.name}
                    onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>I am a...</label>
                  <select
                    className="form-control"
                    value={authForm.roleTag}
                    onChange={(e) => setAuthForm({ ...authForm, roleTag: e.target.value })}
                  >
                    <option value="Student">Student</option>
                    <option value="Senior Member">Senior Member</option>
                    <option value="Working Professional">Working Professional</option>
                    <option value="Homemaker / Neighbor">Homemaker / Neighbor</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Skills I Can Help With (comma separated)</label>
                  <input
                    className="form-control"
                    placeholder="e.g., Online Orders, PC Setup, Speech Listener"
                    value={authForm.skills}
                    onChange={(e) => setAuthForm({ ...authForm, skills: e.target.value })}
                  />
                </div>
              </>
            )}

            <div className="form-group">
              <label>Email Address</label>
              <input
                type="email"
                className="form-control"
                placeholder="you@example.com"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label>Password</label>
              <input
                type="password"
                className="form-control"
                placeholder="••••••••"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                required
              />
            </div>

            <button type="submit" className="btn-primary" style={{ marginTop: 8 }}>
              {isRegister ? "Create Account & Get 100 Coins 🪙" : "Log In to Kairomint"}
            </button>
          </form>

          <p style={{ textAlign: "center", marginTop: 18, color: "#475569", fontSize: "0.95rem" }}>
            {isRegister ? "Already have an account?" : "New to Kairomint?"}{" "}
            <button
              type="button"
              onClick={() => setIsRegister(!isRegister)}
              style={{
                background: "none",
                border: "none",
                color: "#059669",
                fontWeight: 800,
                cursor: "pointer",
                textDecoration: "underline",
              }}
            >
              {isRegister ? "Log In" : "Sign Up Free (100 Coins)"}
            </button>
          </p>
        </div>
      </div>
    );
  }

  const calculatedCost = (durationMinutes / 15) * 10;
  const displayedTasks =
    activeTab === "mytasks"
      ? tasks.filter((t) => t.createdBy === user._id || t.acceptedBy === user._id)
      : tasks;

  return (
    <div>
      {toast && <div className="toast">{toast}</div>}

      {/* TOP NAVBAR */}
      <nav className="navbar">
        <div className="brand">⏳ KAIROMINT</div>

        <div className="nav-tabs">
          <button
            className={`nav-tab ${activeTab === "feed" ? "active" : ""}`}
            onClick={() => setActiveTab("feed")}
          >
            Errand Feed
          </button>
          <button
            className={`nav-tab ${activeTab === "community" ? "active" : ""}`}
            onClick={() => setActiveTab("community")}
          >
            Community ({members.length})
          </button>
          <button
            className={`nav-tab ${activeTab === "mytasks" ? "active" : ""}`}
            onClick={() => setActiveTab("mytasks")}
          >
            My Tasks
          </button>
        </div>

        <div className="nav-right">
          <span className="coin-pill">🪙 {user.coins} Kairo Coins</span>
          <button className="btn-bonus" onClick={handleDailyBonus}>
            +10 Daily
          </button>
          <span className="user-chip">
            👤 {user.name} ★ {user.rating}
          </span>
          <button className="btn-logout" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </nav>

      {/* LIVE PULSE BAR */}
      <div className="pulse-bar">
        <div className="pulse-pill">
          <span className="pulse-dot" />
          <span>
            {members.length} community members active • {tasks.filter((t) => t.status === "open").length} open errands ready for help
          </span>
        </div>
      </div>

      {/* MAIN CONTENT */}
      <div className="container">
        {activeTab === "community" ? (
          <div>
            <h2 style={{ marginBottom: 18, fontSize: "1.5rem" }}>Community Directory</h2>
            <div className="members-grid">
              {members.map((m) => (
                <div key={m._id} className="member-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h3 style={{ fontSize: "1.25rem", fontWeight: 800 }}>{m.name}</h3>
                    <span className="cat-badge">{m.roleTag || "Member"}</span>
                  </div>
                  <p style={{ marginTop: 6, fontWeight: 700, color: "#b45309" }}>
                    ★ {m.rating} ({m.ratingCount || 0} reviews) • {m.tasksHelped || 0} Tasks Helped
                  </p>
                  <div className="skill-tags">
                    {(m.skills || []).map((skill, i) => (
                      <span key={i} className="skill-tag">
                        {skill}
                      </span>
                    ))}
                  </div>
                  <button
                    className="btn-accept"
                    style={{ width: "100%", marginTop: 8 }}
                    onClick={() => setActiveTab("feed")}
                  >
                    Post a Request for Help
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="bento-grid">
            {/* LEFT: POST REQUEST CARD */}
            <div className="post-card">
              <h2>Post a Request</h2>
              <form onSubmit={handleCreateTask}>
                <div className="form-group">
                  <label>Title</label>
                  <input
                    className="form-control"
                    placeholder="e.g., Help booking train tickets online"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Category</label>
                  <div className="cat-pills">
                    {CATEGORIES.map((cat) => (
                      <button
                        type="button"
                        key={cat}
                        className={`cat-pill ${category === cat ? "selected" : ""}`}
                        onClick={() => setCategory(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="form-group">
                  <label>Description</label>
                  <textarea
                    rows="3"
                    className="form-control"
                    placeholder="Describe what step-by-step guidance or listening help you need..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Duration (Fixed Rate: 10 Coins / 15 Mins)</label>
                  <select
                    className="form-control"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  >
                    {DURATIONS.map((d) => (
                      <option key={d.mins} value={d.mins}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={complianceAgreed}
                    onChange={(e) => setComplianceAgreed(e.target.checked)}
                  />
                  <span>
                    I confirm this request involves no pirated content, paid textbooks, or academic cheating.
                  </span>
                </label>

                <button type="submit" className="btn-primary">
                  Post & Lock {calculatedCost} Coins 🔒
                </button>
              </form>
            </div>

            {/* RIGHT: ERRAND FEED */}
            <div>
              <div className="feed-header">
                <h2 style={{ fontSize: "1.5rem" }}>
                  {activeTab === "mytasks" ? "My Active & Posted Tasks" : "Community Errand Feed"}
                </h2>
              </div>

              {displayedTasks.length === 0 ? (
                <div className="task-card" style={{ textAlign: "center", color: "#64748b" }}>
                  No errands here yet. Post the first request on the left!
                </div>
              ) : (
                displayedTasks.map((task) => {
                  const isPoster = task.createdBy === user._id;
                  const isHelper = task.acceptedBy === user._id;

                  return (
                    <div key={task._id} className="task-card">
                      <div className="badge-row">
                        <span className={`status-badge status-${task.status}`}>{task.status}</span>
                        <span className="cat-badge">{task.category}</span>
                        <span className="cat-badge">⏱️ {task.durationMinutes} Mins</span>
                      </div>

                      <h3 className="task-title">{task.title}</h3>
                      <p className="task-desc">{task.description}</p>

                      <p className="task-meta">
                        👤 Posted by <strong>{task.createdByName}</strong> (★ {task.createdByRating})
                        {task.acceptedByName && (
                          <>
                            {" "}
                            - 🤝 Accepted by <strong>{task.acceptedByName}</strong>
                          </>
                        )}
                      </p>

                      <div className="task-footer">
                        <span className="reward-tag">🪙 {task.coinReward} Kairo Coins</span>

                        <div className="btn-group">
                          {task.status === "open" && !isPoster && (
                            <button className="btn-accept" onClick={() => handleAcceptTask(task)}>
                              Accept Errand
                            </button>
                          )}

                          {task.status === "in-progress" && (isPoster || isHelper) && (
                            <button className="btn-call" onClick={() => setActiveCallTask(task)}>
                              📹 Join Live Call & Screen Share
                            </button>
                          )}

                          {task.status === "open" && !isPoster && (
                            <button className="btn-flag" onClick={() => handleFlagTask(task._id)}>
                              🚩 Flag
                            </button>
                          )}

                          {task.status === "open" && isPoster && (
                            <button
                              onClick={() => handleCancelTask(task._id)}
                              style={{
                                background: "#fee2e2",
                                color: "#b91c1c",
                                border: "1px solid #fecaca",
                                padding: "6px 12px",
                                borderRadius: "8px",
                                fontWeight: "600",
                                cursor: "pointer",
                              }}
                            >
                              Cancel & Refund
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* LIVE JITSI VIDEO & ESCROW RELEASE MODAL */}
      {activeCallTask && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <div className="modal-header">
              <div>
                <h2 style={{ fontSize: "1.35rem" }}>{activeCallTask.title}</h2>
                <p style={{ color: "#475569", fontSize: "0.9rem" }}>
                  Live WebRTC Room • Click the monitor icon below to share your screen
                </p>
              </div>
              <button className="btn-logout" onClick={() => setActiveCallTask(null)}>
                ✕ Close
              </button>
            </div>

            <JitsiEmbed taskId={activeCallTask._id} userName={user.name} />

            <div className="modal-footer">
              <span className="reward-tag">🔒 Escrow Held: {activeCallTask.coinReward} Kairo Coins</span>

              {activeCallTask.createdBy === user._id ? (
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <label style={{ fontWeight: 700 }}>Rate Helper:</label>
                  <select
                    className="form-control"
                    style={{ width: "auto", padding: "8px 12px" }}
                    value={ratingGiven}
                    onChange={(e) => setRatingGiven(Number(e.target.value))}
                  >
                    <option value={5}>5 ★ (Excellent)</option>
                    <option value={4}>4 ★ (Great)</option>
                    <option value={3}>3 ★ (Good)</option>
                    <option value={2}>2 ★ (Fair)</option>
                    <option value={1}>1 ★ (Poor)</option>
                  </select>
                  <button
                    className="btn-accept"
                    onClick={() => handleCompleteTask(activeCallTask._id)}
                  >
                    ✅ Mark Complete & Release Coins
                  </button>
                </div>
              ) : (
                <p style={{ fontWeight: 600, color: "#059669" }}>
                  Waiting for {activeCallTask.createdByName} to mark complete & release coins...
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
