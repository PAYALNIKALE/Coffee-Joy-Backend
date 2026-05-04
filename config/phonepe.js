const { StandardCheckoutClient, Env } = require("pg-sdk-node");

const phonepeClient = StandardCheckoutClient.getInstance(
  process.env.CLIENT_ID,
  process.env.CLIENT_SECRET,
  1,
  Env.SANDBOX //  productiion: Env.PRODUCTION
);

module.exports = phonepeClient;

