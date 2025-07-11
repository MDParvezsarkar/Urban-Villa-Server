const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { connectDB, client } = require("./config/db");

dotenv.config();
const app = express();
const port = process.env.PORT || 5000;

// Connect MongoDB collections
const apartmentCollection = client.db("UrbanVilla").collection("apartments");
const agreementCollection = client.db("UrbanVilla").collection("agreements");
const usersCollection = client.db("UrbanVilla").collection("users"); // ✅ Fix added

// Middlewares
app.use(cors());
app.use(express.json());

// Root route
app.get("/", (req, res) => {
  res.send("Server is running");
});

// ✅ POST: Save user (Only if not exists)
app.post("/users", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).send({ message: "Email is required" });
    }

    const userExists = await usersCollection.findOne({ email });

    if (userExists) {
      return res.status(200).send({
        message: "User already exists",
        inserted: false,
      });
    }

    const result = await usersCollection.insertOne(req.body);
    res.send(result);
  } catch (error) {
    console.error("User insert error:", error);
    res.status(500).send({ message: "Server error" });
  }
});

// ✅ GET: All apartments with pagination
app.get("/apartments", async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 6;
  const skip = (page - 1) * limit;

  const total = await apartmentCollection.countDocuments();
  const apartments = await apartmentCollection
    .find()
    .skip(skip)
    .limit(limit)
    .toArray();

  res.send({
    totalPages: Math.ceil(total / limit),
    apartments,
  });
});

// ✅ GET: Search by rent range
app.get("/apartments/search", async (req, res) => {
  const min = parseInt(req.query.min);
  const max = parseInt(req.query.max);
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 6;
  const skip = (page - 1) * limit;

  const filter = { rent: { $gte: min, $lte: max } };

  const total = await apartmentCollection.countDocuments(filter);
  const results = await apartmentCollection
    .find(filter)
    .skip(skip)
    .limit(limit)
    .toArray();

  res.send({
    apartments: results,
    totalPages: Math.ceil(total / limit),
  });
});

// ✅ POST: New agreement
app.post("/agreements", async (req, res) => {
  const agreement = req.body;

  // Check if user already made agreement
  const existing = await agreementCollection.findOne({
    userEmail: agreement.userEmail,
  });

  if (existing) {
    return res
      .status(400)
      .send({ message: "You have already applied for an apartment." });
  }

  const result = await agreementCollection.insertOne(agreement);
  res.send(result);
});

// ✅ Start server
app.listen(port, async () => {
  await connectDB(); // Ensure Mongo connected before server starts
  console.log(`🚀 Server running at http://localhost:${port}`);
});
