const axios = require("axios");
console.log("SHIPROCKET_BASE_URL", process.env.SHIPROCKET_BASE_URL);
const db = require('../config/db.js');

const shiprocket = axios.create({
  baseURL: process.env.SHIPROCKET_BASE_URL,
  headers: {
    "Content-Type": "application/json"
  }
  
});


module.exports = shiprocket;