const { client } = require("../config/db");

const verifyAdmin = async (req, res, next) => {
  const email = req.decoded.email;
  const usersCollection = client.db("UrbanVilla").collection("users");

  const user = await usersCollection.findOne({ email });

  if (user?.role !== "admin") {
    return res.status(403).send({ message: "forbidden" });
  }

  next();
};

module.exports = verifyAdmin;
