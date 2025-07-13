const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { connectDB, client } = require("./config/db");
const admin = require("firebase-admin");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const verifyFBToken = require("./middleware/verifyFBToken");
const verifyAdmin = require("./middleware/verifyAdmin");

dotenv.config();
const app = express();
const port = process.env.PORT || 5000;

// 🔌 Connect MongoDB collections
const apartmentCollection = client.db("UrbanVilla").collection("apartments");
const agreementCollection = client.db("UrbanVilla").collection("agreements");
const usersCollection = client.db("UrbanVilla").collection("users");
const announcementCollection = client
  .db("UrbanVilla")
  .collection("announcements");

// 🛡️ Middleware
app.use(cors());
app.use(express.json());

const serviceAccount = require("./firebase-admin-key.json");
const { ObjectId } = require("mongodb");
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// ✅ Root route
app.get("/", (req, res) => {
  res.send("Server is running");
});

// ✅ PUT: Upsert user (preserve role if already exists)
app.put("/users/:email", async (req, res) => {
  const email = req.params.email;
  const incomingUser = req.body;

  const existingUser = await usersCollection.findOne({ email });

  let updateDoc;
  if (existingUser) {
    // Keep previous role
    updateDoc = {
      $set: {
        name: incomingUser.name,
        photoURL: incomingUser.photoURL,
      },
    };
  } else {
    // Set default role to user
    updateDoc = {
      $set: {
        ...incomingUser,
        role: "user",
      },
    };
  }

  const options = { upsert: true };
  const result = await usersCollection.updateOne({ email }, updateDoc, options);
  res.send(result);
});

// ✅ GET: Get user's role
app.get("/users/role/:email", async (req, res) => {
  const email = req.params.email;
  const user = await usersCollection.findOne({ email });

  if (!user) {
    return res.status(404).send({ role: null });
  }

  res.send({ role: user.role });
});

// ✅ PATCH: Set user role (admin only)
app.patch(
  "/users/role/:email",
  verifyFBToken,
  verifyAdmin,
  async (req, res) => {
    const targetEmail = req.params.email;
    const { role } = req.body;

    const result = await usersCollection.updateOne(
      { email: targetEmail },
      { $set: { role } }
    );

    res.send(result);
  }
);

// ✅ GET: All users
app.get("/users", verifyFBToken, verifyAdmin, async (req, res) => {
  const users = await usersCollection.find().toArray();
  res.send(users);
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

// ✅ GET: Search apartments by rent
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

// ✅ POST: Create agreement (only if not already applied)
app.post("/agreements", verifyFBToken, async (req, res) => {
  const agreement = req.body;
  agreement.userEmail = req.decoded.email;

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

// ✅ POST: Add announcement
app.post("/announcements", verifyFBToken, verifyAdmin, async (req, res) => {
  const { title, description } = req.body;
  const createdAt = new Date();
  const result = await announcementCollection.insertOne({ title, description, createdAt });
  res.send(result);
});

// ✅ GET: All announcements
app.get("/announcements", async (req, res) => {
  const result = await announcementCollection.find().sort({ createdAt: -1 }).toArray();
  res.send(result);
});

// ✅ POST: Add new coupon
app.post("/coupons", async (req, res) => {
  const coupon = req.body;
  const result = await client
    .db("UrbanVilla")
    .collection("coupons")
    .insertOne(coupon);
  res.send({ insertedId: result.insertedId, newCoupon: coupon });
});

// ✅ GET: All coupons
app.get("/coupons", async (req, res) => {
  const coupons = await client
    .db("UrbanVilla")
    .collection("coupons")
    .find()
    .sort({ _id: -1 })
    .toArray();
  res.send(coupons);
});
// ✅ GET: All pending agreements
app.get("/agreements/pending", async (req, res) => {
  const pending = await agreementCollection.find({ status: "pending" }).toArray();
  res.send(pending);
});

// ✅ PATCH: Accept agreement and promote to member
app.patch("/agreements/accept/:id", verifyFBToken, verifyAdmin, async (req, res) => {
  const id = req.params.id;
  const { userEmail, userName } = req.body;

  // 1. Update agreement status
  const agreementResult = await agreementCollection.updateOne(
    { _id: new ObjectId(id) },
    {
      $set: {
        status: "checked",
        updatedAt: new Date(), 
      },
    }
  );

  // 2. Promote to member
  const userResult = await usersCollection.updateOne(
    { email: userEmail },
    { $set: { role: "member" } }
  );

  // 3. Add announcement with proper field names
  const announcementText = `🎉 Welcome ${userName} to the UrbanVilla community as our newest member!`;
  const announcementDoc = {
    title: "New Member Joined",
    description: announcementText,
    createdAt: new Date(), // use this consistently
  };

  const announcementResult = await announcementCollection.insertOne(
    announcementDoc
  );

  res.send({ agreementResult, userResult, announcementResult });
});



// ✅ PATCH: Reject agreement
app.patch("/agreements/reject/:id", async (req, res) => {
  const id = req.params.id;

  // 1. Change agreement status only
  const result = await agreementCollection.updateOne(
    { _id: new ObjectId(id) },
    { $set: { status: "checked" } }
  );

  res.send(result);
});

// ✅ GET: Get user's agreement info
app.get("/agreements/user/:email", verifyFBToken, async (req, res) => {
  const email = req.params.email;

  const agreement = await agreementCollection.findOne({
    userEmail: email,
    status: "checked", 
  });

  if (!agreement) {
    return res.status(404).send({ message: "No approved agreement found." });
  }

  res.send(agreement);
});
// ✅ POST: Create Payment Intent
app.post("/create-payment-intent", async (req, res) => {
  const { rent } = req.body;

  const amount = parseInt(rent * 100); 

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: "usd",
      payment_method_types: ["card"],
    });

    res.send({
      clientSecret: paymentIntent.client_secret,
    });
  } catch (err) {
    res.status(500).send({ error: err.message });
  }
});
app.post("/payments", verifyFBToken, async (req, res) => {
  const paymentData = req.body;
  const result = await client
    .db("UrbanVilla")
    .collection("payments")
    .insertOne(paymentData);

  res.send(result);
});
// ✅ GET: User's payment history
app.get("/payments", verifyFBToken, async (req, res) => {
  const email = req.query.email;

  const payments = await client
    .db("UrbanVilla")
    .collection("payments")
    .find({ userEmail: email })
    .sort({ date: -1 })
    .toArray();

  res.send(payments);
});


// ✅ Start Server
app.listen(port, async () => {
  await connectDB();
  console.log(`🚀 Server running at http://localhost:${port}`);
});
