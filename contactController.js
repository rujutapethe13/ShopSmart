const ContactQuery = require("../models/ContactQuery");

const createContactQuery = async (req, res, next) => {
  try {
    const created = await ContactQuery.create(req.body);
    return res.status(201).json({
      message: "Your message has been submitted.",
      query: created,
    });
  } catch (error) {
    return next(error);
  }
};

const getContactQueries = async (_req, res, next) => {
  try {
    const items = await ContactQuery.find().sort({ createdAt: -1 }).lean();
    return res.json(items);
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createContactQuery,
  getContactQueries,
};
