const router = require("express").Router();
const {createShipment,generateAWB} = require("../controllers/shiprocket.controller");

router.post("/shipment/create", createShipment);

router.post("/shipment/generate-awb", generateAWB);

module.exports = router;
