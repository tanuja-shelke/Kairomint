import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcrypt";
import { MongoClient, ObjectId } from "mongodb";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const client = new MongoClient(process.env.MONGO_URI);
let db;

const BANNED_KEYWORDS = /\b(pirated|torrent|crack|chegg|solution manual|stolen)\b/i;

async function startServer() {
  try {
    await client.connect();
    db = client.db("kairomint");
    console.log("Connected to MongoDB Atlas (kairomint)");

    const PORT = process.env.PORT || 8800;
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Kairomint API running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Database connection failed:", err);
    process.exit(1);
  }
}

// 1. REGISTER USER (100 Seed Coins)
app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, password, skills, roleTag } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: "Name, email, and password are required." });
    }

    const users = db.collection("users");
    const existing = await users.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(400).json({ error: "Email already registered." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const parsedSkills = typeof skills === "string"
      ? skills.split(",").map((s) => s.trim()).filter(Boolean)
      : [];

    const newUser = {
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: hashedPassword,
      roleTag: roleTag || "Community Member",
      skills: parsedSkills.length ? parsedSkills : ["General Help"],
      coins: 100,
      rating: 5.0,
      ratingCount: 0,
      tasksHelped: 0,
      lastDailyBonus: null,
      createdAt: new Date(),
    };

    const result = await users.insertOne(newUser);
    const { password: _, ...safeUser } = newUser;
    res.status(201).json({ ...safeUser, _id: result.insertedId });
  } catch (err) {
    res.status(500).json({ error: "Registration failed." });
  }
});

// 2. LOGIN USER
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await db.collection("users").findOne({ email: email.toLowerCase().trim() });
    if (!user) return res.status(404).json({ error: "User not found." });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(400).json({ error: "Incorrect password." });

    const { password: _, ...safeUser } = user;
    res.json(safeUser);
  } catch (err) {
    res.status(500).json({ error: "Login failed." });
  }
});

// 3. GET ALL COMMUNITY USERS
app.get("/api/users", async (req, res) => {
  try {
    const users = await db
      .collection("users")
      .find({}, { projection: { password: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch community members." });
  }
});

// 4. GET SINGLE USER (Refresh Balance)
app.get("/api/users/:id", async (req, res) => {
  try {
    const user = await db
      .collection("users")
      .findOne({ _id: new ObjectId(req.params.id) }, { projection: { password: 0 } });
    if (!user) return res.status(404).json({ error: "User not found." });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: "Error fetching user." });
  }
});

// 5. DAILY CHECK-IN BONUS (+10 Coins / 24h)
app.post("/api/users/:id/daily-bonus", async (req, res) => {
  try {
    const users = db.collection("users");
    const user = await users.findOne({ _id: new ObjectId(req.params.id) });
    if (!user) return res.status(404).json({ error: "User not found." });

    const now = new Date();
    if (user.lastDailyBonus) {
      const hoursElapsed = (now - new Date(user.lastDailyBonus)) / (1000 * 60 * 60);
      if (hoursElapsed < 24) {
        return res.status(400).json({ error: "Daily bonus already claimed! Come back tomorrow." });
      }
    }

    await users.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $inc: { coins: 10 }, $set: { lastDailyBonus: now } }
    );

    res.json({ message: "+10 Daily Kairo Coins claimed!", coins: user.coins + 10 });
  } catch (err) {
    res.status(500).json({ error: "Failed to claim bonus." });
  }
});

// 6. GET ALL TASKS
app.get("/api/tasks", async (req, res) => {
  try {
    const tasks = await db
      .collection("tasks")
      .find({ status: { $ne: "under_review" } })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(tasks);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch tasks." });
  }
});

// 7. CREATE TASK (Escrow Deduction + Keyword Filter + Fixed Pricing)
app.post("/api/tasks", async (req, res) => {
  try {
    const { title, description, category, durationMinutes, userId, complianceAgreed } = req.body;

    if (!complianceAgreed) {
      return res.status(400).json({ error: "Please check the community integrity agreement." });
    }
    if (!title || !description) {
      return res.status(400).json({ error: "Title and description are required." });
    }
    if (BANNED_KEYWORDS.test(title) || BANNED_KEYWORDS.test(description)) {
      return res.status(400).json({ error: "Request blocked: prohibited piracy or academic dishonesty terms detected." });
    }

    const duration = Number(durationMinutes);
    if (duration < 15 || duration > 360 || duration % 15 !== 0) {
      return res.status(400).json({ error: "Duration must be between 15 and 360 minutes." });
    }

    const coinReward = (duration / 15) * 10;
    const users = db.collection("users");
    const poster = await users.findOne({ _id: new ObjectId(userId) });

    if (!poster) return res.status(404).json({ error: "User not found." });
    if (poster.coins < coinReward) {
      return res.status(400).json({ error: `Insufficient balance. You need ${coinReward} Kairo Coins.` });
    }

    // Deduct coins into virtual escrow
    await users.updateOne(
      { _id: new ObjectId(userId) },
      { $inc: { coins: -coinReward } }
    );

    const newTask = {
      title: title.trim(),
      description: description.trim(),
      category: category || "Tech Help",
      durationMinutes: duration,
      coinReward,
      status: "open",
      createdBy: userId,
      createdByName: poster.name,
      createdByRating: poster.rating,
      acceptedBy: null,
      acceptedByName: null,
      flagCount: 0,
      createdAt: new Date(),
    };

    const result = await db.collection("tasks").insertOne(newTask);
    res.status(201).json({ ...newTask, _id: result.insertedId });
  } catch (err) {
    res.status(500).json({ error: "Failed to post task." });
  }
});

// 8. ACCEPT TASK
app.put("/api/tasks/:id/accept", async (req, res) => {
  try {
    const { helperId } = req.body;
    const tasks = db.collection("tasks");
    const users = db.collection("users");

    const task = await tasks.findOne({ _id: new ObjectId(req.params.id) });
    if (!task) return res.status(404).json({ error: "Task not found." });
    if (task.status !== "open") return res.status(400).json({ error: "Task is no longer open." });
    if (task.createdBy === helperId) return res.status(400).json({ error: "You cannot accept your own request." });

    const helper = await users.findOne({ _id: new ObjectId(helperId) });
    if (!helper) return res.status(404).json({ error: "Helper account not found." });

    await tasks.updateOne(
      { _id: new ObjectId(req.params.id) },
      {
        $set: {
          status: "in-progress",
          acceptedBy: helperId,
          acceptedByName: helper.name,
        },
      }
    );

    res.json({ message: "Errand accepted! Live call room unlocked." });
  } catch (err) {
    res.status(500).json({ error: "Failed to accept task." });
  }
});

// 9. COMPLETE TASK (Release Escrow + Update Rolling Rating)
app.put("/api/tasks/:id/complete", async (req, res) => {
  try {
    const { ratingGiven } = req.body;
    const rating = Math.min(5, Math.max(1, Number(ratingGiven) || 5));

    const tasks = db.collection("tasks");
    const users = db.collection("users");

    const task = await tasks.findOne({ _id: new ObjectId(req.params.id) });
    if (!task) return res.status(404).json({ error: "Task not found." });
    if (task.status !== "in-progress") return res.status(400).json({ error: "Task is not in progress." });

    await tasks.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { status: "completed", completedAt: new Date() } }
    );

    const helper = await users.findOne({ _id: new ObjectId(task.acceptedBy) });
    if (helper) {
      const prevCount = helper.ratingCount || 0;
      const newCount = prevCount + 1;
      const newRating = Number((((helper.rating * prevCount) + rating) / newCount).toFixed(1));

      await users.updateOne(
        { _id: new ObjectId(task.acceptedBy) },
        {
          $inc: { coins: task.coinReward, tasksHelped: 1 },
          $set: { rating: newRating, ratingCount: newCount },
        }
      );
    }

    res.json({ message: `Task completed! ${task.coinReward} Kairo Coins transferred to ${task.acceptedByName}.` });
  } catch (err) {
    res.status(500).json({ error: "Failed to complete task." });
  }
});

// 10. FLAG TASK (Auto-hide at 2 flags)
app.post("/api/tasks/:id/flag", async (req, res) => {
  try {
    const tasks = db.collection("tasks");
    const updated = await tasks.findOneAndUpdate(
      { _id: new ObjectId(req.params.id) },
      { $inc: { flagCount: 1 } },
      { returnDocument: "after" }
    );

    if (updated && updated.flagCount >= 2) {
      await tasks.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { status: "under_review" } }
      );
    }

    res.json({ message: "Task flagged for community review." });
  } catch (err) {
    res.status(500).json({ error: "Failed to flag task." });
  }
});

// 11. CANCEL OPEN TASK & REFUND ESCROWED COINS
app.delete("/api/tasks/:id", async (req, res) => {
  try {
    const { userId } = req.body;
    if (!ObjectId.isValid(req.params.id) || !ObjectId.isValid(userId)) {
      return res.status(400).json({ error: "Invalid task or user ID." });
    }

    const taskId = new ObjectId(req.params.id);
    const task = await db.collection("tasks").findOne({ _id: taskId });

    if (!task) {
      return res.status(404).json({ error: "Task not found." });
    }
    if (task.createdBy.toString() !== userId) {
      return res.status(403).json({ error: "Only the task creator can cancel this request." });
    }
    if (task.status !== "open") {
      return res.status(400).json({ error: "Cannot cancel a task already in progress or completed." });
    }

    // Refund escrowed Kairo Coins back to the requester
    await db.collection("users").updateOne(
      { _id: new ObjectId(userId) },
      { $inc: { coins: task.coinReward } }
    );

    // Delete the open task document
    await db.collection("tasks").deleteOne({ _id: taskId });

    res.json({ message: `Task cancelled and ${task.coinReward} Kairo Coins refunded.` });
  } catch (err) {
    res.status(500).json({ error: "Failed to cancel task." });
  }
});

startServer();
