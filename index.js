const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { connectDB, client } = require("./config/db");

dotenv.config();
const app = express();
const port = process.env.PORT || 5000;

// MongoDB Collection
const apartmentCollection = client.db("UrbanVilla").collection("apartments");
const agreementCollection = client.db("UrbanVilla").collection("agreements");

// Middlewares
app.use(cors());
app.use(express.json());

// Routes
app.get("/", (req, res) => {
  res.send("Server is running");
});

// GET: All apartments with pagination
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

// GET: Rent range search
app.get("/apartments/search", async (req, res) => {
  const min = parseInt(req.query.min);
  const max = parseInt(req.query.max);

  const results = await apartmentCollection
    .find({ rent: { $gte: min, $lte: max } })
    .toArray();

  res.send(results);
});

// POST: Make new agreement
app.post("/agreements", async (req, res) => {
  const agreement = req.body;

  // Check if user already made an agreement for an apartment
  const existing = await agreementCollection.findOne({
    userEmail: agreement.userEmail,
  });

  if (existing) {
    return res.status(400).send({ message: "You have already applied for an apartment." });
  }

  const result = await agreementCollection.insertOne(agreement);
  res.send(result);
});

// Start server
app.listen(port, async () => {
  await connectDB();
  console.log(`🚀 Server running on http://localhost:${port}`);
});
