const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const { connectDB, client } = require("./config/db");
const admin = require("firebase-admin");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const verifyFBToken = require("./middleware/verifyFBToken");
const verifyAdmin = require("./middleware/verifyAdmin");
const { ObjectId } = require("mongodb");

dotenv.config();
const app = express();
const port = process.env.PORT || 5000;

// 🔐 Firebase Admin SDK Init
const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString(
  "utf8"
);
const serviceAccount = JSON.parse(decodedKey);
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// 📦 MongoDB Collections
const apartmentCollection = client.db("UrbanVilla").collection("apartments");
const agreementCollection = client.db("UrbanVilla").collection("agreements");
const usersCollection = client.db("UrbanVilla").collection("users");
const announcementCollection = client
  .db("UrbanVilla")
  .collection("announcements");
const couponsCollection = client.db("UrbanVilla").collection("coupons");
const paymentsCollection = client.db("UrbanVilla").collection("payments");

// 🛡️ Middleware
app.use(cors());
app.use(express.json());

// ✅ Root Route
app.get("/", (req, res) => {
  res.send("UrbanVilla Server is Running");
});

// ✅ PUT: Upsert user with role preserve
app.put("/users/:email", async (req, res) => {
  const email = req.params.email;
  const incomingUser = req.body;
  const existingUser = await usersCollection.findOne({ email });

  const updateDoc = existingUser
    ? { $set: { name: incomingUser.name, photoURL: incomingUser.photoURL } }
    : { $set: { ...incomingUser, role: "user", noticeCount: 0 } };

  const options = { upsert: true };
  const result = await usersCollection.updateOne({ email }, updateDoc, options);
  res.send(result);
});

// ✅ GET: User Role
app.get("/users/role/:email", async (req, res) => {
  const email = req.params.email;
  const user = await usersCollection.findOne({ email });
  if (!user) return res.status(404).send({ role: null });
  res.send({ role: user.role });
});

// ✅ PATCH: Update Role
app.patch(
  "/users/role/:email",
  verifyFBToken,
  verifyAdmin,
  async (req, res) => {
    const result = await usersCollection.updateOne(
      { email: req.params.email },
      { $set: { role: req.body.role } }
    );
    res.send(result);
  }
);

// ✅ GET: All Users
app.get("/users", verifyFBToken, verifyAdmin, async (req, res) => {
  const users = await usersCollection.find().toArray();
  res.send(users);
});

// ✅ PATCH: Initialize noticeCount for all
app.patch("/users/initialize-notice", verifyAdmin, async (req, res) => {
  const result = await usersCollection.updateMany(
    { noticeCount: { $exists: false } },
    { $set: { noticeCount: 0 } }
  );
  res.send({ updatedCount: result.modifiedCount });
});

// ✅ GET: Apartments (Paginated)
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

  res.send({ totalPages: Math.ceil(total / limit), apartments });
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

  res.send({ apartments: results, totalPages: Math.ceil(total / limit) });
});

// ✅ POST: Create Agreement
app.post("/agreements", verifyFBToken, async (req, res) => {
  const agreement = req.body;
  agreement.userEmail = req.decoded.email;

  const existing = await agreementCollection.findOne({
    userEmail: agreement.userEmail,
  });
  if (existing) return res.status(400).send({ message: "Already applied." });

  const result = await agreementCollection.insertOne(agreement);
  res.send(result);
});

// ✅ GET: Pending Agreements
app.get("/agreements/pending", async (req, res) => {
  const pending = await agreementCollection
    .find({ status: "pending" })
    .toArray();
  res.send(pending);
});

// ✅ PATCH: Accept Agreement
app.patch(
  "/agreements/accept/:id",
  verifyFBToken,
  verifyAdmin,
  async (req, res) => {
    const { userEmail, userName } = req.body;

    const agreementResult = await agreementCollection.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { status: "checked", updatedAt: new Date() } }
    );

    const userResult = await usersCollection.updateOne(
      { email: userEmail },
      { $set: { role: "member" } }
    );

    const announcementResult = await announcementCollection.insertOne({
      title: "New Member Joined",
      description: `🎉 Welcome ${userName} to the UrbanVilla community!`,
      createdAt: new Date(),
    });

    res.send({ agreementResult, userResult, announcementResult });
  }
);

// ✅ PATCH: Reject Agreement & Delete it
app.patch("/agreements/reject/:id", async (req, res) => {
  const id = req.params.id;

  try {
    // Step 1: Delete the agreement
    const deleteResult = await agreementCollection.deleteOne({ _id: new ObjectId(id) });

    // Optional: You can check if it was found and deleted
    if (deleteResult.deletedCount === 0) {
      return res.status(404).send({ message: "Agreement not found to delete." });
    }

    res.send({ message: "Agreement rejected and deleted successfully." });
  } catch (error) {
    console.error("❌ Error deleting agreement:", error);
    res.status(500).send({ message: "Internal server error" });
  }
});


// ✅ GET: Approved Agreement by User
app.get("/agreements/user/:email", async (req, res) => {
  const email = req.params.email;
  const agreement = await agreementCollection.findOne({ userEmail: email });

  if (!agreement) {
    
    return res.status(200).send(null); 
  }

  res.send(agreement);
});
// ✅ GET: All booked apartments (agreements with status "checked")
app.get("/agreements/checked", async (req, res) => {
  const booked = await agreementCollection.find({ status: "checked" }).toArray();
  res.send(booked);
});

// ✅ POST: Add Announcement
app.post("/announcements", verifyFBToken, verifyAdmin, async (req, res) => {
  const { title, description } = req.body;
  const result = await announcementCollection.insertOne({
    title,
    description,
    createdAt: new Date(),
  });
  res.send(result);
});

// ✅ GET: All Announcements
app.get("/announcements", async (req, res) => {
  const result = await announcementCollection
    .find()
    .sort({ createdAt: -1 })
    .toArray();
  res.send(result);
});

// ✅ COUPONS
app.post("/coupons", async (req, res) => {
  const result = await couponsCollection.insertOne(req.body);
  res.send({ insertedId: result.insertedId, newCoupon: req.body });
});

app.get("/coupons", async (req, res) => {
  const coupons = await couponsCollection.find().sort({ _id: -1 }).toArray();
  res.send(coupons);
});

app.patch("/coupons/:id", verifyFBToken, verifyAdmin, async (req, res) => {
  const result = await couponsCollection.updateOne(
    { _id: new ObjectId(req.params.id) },
    { $set: { available: req.body.available } }
  );
  res.send(result);
});

// ✅ PAYMENTS & STRIPE
app.post("/create-payment-intent", async (req, res) => {
  const amount = parseInt(req.body.rent * 100);
  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: "usd",
      payment_method_types: ["card"],
    });
    res.send({ clientSecret: paymentIntent.client_secret });
  } catch (err) {
    res.status(500).send({ error: err.message });
  }
});

app.post("/payments", verifyFBToken, async (req, res) => {
  const result = await paymentsCollection.insertOne(req.body);
  res.send(result);
});

app.get("/payments", verifyFBToken, async (req, res) => {
  const payments = await paymentsCollection
    .find({ userEmail: req.query.email })
    .sort({ date: -1 })
    .toArray();
  res.send(payments);
});

// ✅ ADMIN DASHBOARD STATS
app.get("/admin-stats", verifyFBToken, verifyAdmin, async (req, res) => {
  const totalRooms = await apartmentCollection.estimatedDocumentCount();
  const agreedRooms = await agreementCollection.countDocuments({
    status: "checked",
  });
  const availableRooms = totalRooms - agreedRooms;
  const totalUsers = await usersCollection.countDocuments({ role: "user" });
  const totalMembers = await usersCollection.countDocuments({ role: "member" });

  const availablePercentage = ((availableRooms / totalRooms) * 100).toFixed(1);
  const agreedPercentage = ((agreedRooms / totalRooms) * 100).toFixed(1);

  res.send({
    totalRooms,
    totalUsers,
    totalMembers,
    availablePercentage,
    agreedPercentage,
  });
});

// ✅ SEND RENT NOTICES
app.patch("/notices/send", verifyFBToken, verifyAdmin, async (req, res) => {
  const currentMonth = new Date().toLocaleString("default", { month: "long" });
  const currentDate = new Date().toISOString().split("T")[0];

  const members = await usersCollection.find({ role: "member" }).toArray();
  let updatedCount = 0;
  let announcements = [];

  for (const member of members) {
    const hasPaid = await paymentsCollection.findOne({
      userEmail: member.email,
      month: currentMonth,
    });

    if (!hasPaid) {
      const newNoticeCount = (member.noticeCount || 0) + 1;
      const updateDoc = { $set: { noticeCount: newNoticeCount } };

      if (newNoticeCount >= 3) {
        updateDoc.$set.role = "user";
        updateDoc.$set.noticeCount = 0;

        // ✅ Announcement
        const announcement = {
          title: "Membership Downgraded",
          description: `Due to non-payment for 3 consecutive months, ${
            member.name || member.email
          }'s membership has been downgraded.`,
          createdAt: currentDate,
        };
        await announcementCollection.insertOne(announcement);
        announcements.push(announcement);

        // ✅ Delete agreement
        await agreementCollection.deleteOne({ userEmail: member.email });
      }

      await usersCollection.updateOne({ email: member.email }, updateDoc);
      updatedCount++;
    }
  }

  res.send({
    message: `${updatedCount} members checked and updated.`,
    announcements,
  });
});




// ✅ START SERVER
app.listen(port, async () => {
  await connectDB();
  console.log(`🚀 Server running on http://localhost:${port}`);
});
