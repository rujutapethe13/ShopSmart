const express = require("express");
const {
  createContactQuery,
  getContactQueries,
} = require("../controllers/contactController");

const router = express.Router();

router.post("/contact", createContactQuery);
router.get("/contact", getContactQueries);

module.exports = router;
