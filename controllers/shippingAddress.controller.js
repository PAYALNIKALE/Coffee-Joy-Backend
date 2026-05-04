const db = require("../config/db.js");
const logger = require("../config/logger.js");

const VALID_ADDRESS_TYPES = ["home", "office", "other"];

/* =========================
   ADD SHIPPING ADDRESS
========================= */
const addShippingAddress = async (req, res) => {
  try {
    const userId = req.user.id;

    const {
      full_name,
      phone,
      address_type,
      address_line1,
      address_line2,
      city,
      state,
      postal_code,
      country,
      is_default = false
    } = req.body;

    // validation
    if (
      !full_name ||
      !phone ||
      !address_type ||
      !address_line1 ||
      !city ||
      !state ||
      !postal_code ||
      !country
    ) {
      return res.status(400).json({
        success: false,
        message: "All required fields are mandatory"
      });
    }

    if (!VALID_ADDRESS_TYPES.includes(address_type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid address type (home | office | other)"
      });
    }

    // duplicate address check
    const [existing] = await db.execute(
      `SELECT id FROM shipping_addresses
       WHERE user_id = ?
       AND address_line1 = ?
       AND city = ?
       AND state = ?
       AND postal_code = ?
       AND country = ?`,
      [userId, address_line1, city, state, postal_code, country]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Address already exists"
      });
    }

    // reset old default address
    if (is_default) {
      await db.execute(
        "UPDATE shipping_addresses SET is_default = false WHERE user_id = ?",
        [userId]
      );
    }

    // insert new address
    await db.execute(
      `INSERT INTO shipping_addresses
      (user_id, full_name, phone, address_type, address_line1, address_line2, city, state, postal_code, country, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        full_name,
        phone,
        address_type,
        address_line1,
        address_line2 || null,
        city,
        state,
        postal_code,
        country,
        is_default
      ]
    );

    logger.info(`Shipping address added | userId=${userId}`);

    return res.status(201).json({
      success: true,
      message: "Shipping address added successfully"
    });

  } catch (error) {
    logger.error(`Add address error | ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

/* =========================
   GET SHIPPING ADDRESSES
========================= */
const getShippingAddresses = async (req, res) => {
  try {
    const userId = req.user.id;

    const [rows] = await db.execute(
      "SELECT * FROM shipping_addresses WHERE user_id = ? ORDER BY is_default DESC",
      [userId]
    );

    return res.json({
      success: true,
      data: rows
    });

  } catch (error) {
    logger.error(`Fetch address error | ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

/* =========================
   UPDATE SHIPPING ADDRESS
========================= */
const updateShippingAddress = async (req, res) => {
  try {
    const userId = req.user.id;
    const addressId = req.params.id;

    const {
      full_name,
      phone,
      address_type,
      address_line1,
      address_line2,
      city,
      state,
      postal_code,
      country,
      is_default = false
    } = req.body;

    if (
      !full_name ||
      !phone ||
      !address_type ||
      !address_line1 ||
      !city ||
      !state ||
      !postal_code ||
      !country
    ) {
      return res.status(400).json({
        success: false,
        message: "All required fields are mandatory"
      });
    }

    if (!VALID_ADDRESS_TYPES.includes(address_type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid address type"
      });
    }

    // reset old default
    if (is_default) {
      await db.execute(
        "UPDATE shipping_addresses SET is_default = false WHERE user_id = ?",
        [userId]
      );
    }

    const [result] = await db.execute(
      `UPDATE shipping_addresses SET
        full_name = ?,
        phone = ?,
        address_type = ?,
        address_line1 = ?,
        address_line2 = ?,
        city = ?,
        state = ?,
        postal_code = ?,
        country = ?,
        is_default = ?
       WHERE id = ? AND user_id = ?`,
      [
        full_name,
        phone,
        address_type,
        address_line1,
        address_line2 || null,
        city,
        state,
        postal_code,
        country,
        is_default,
        addressId,
        userId
      ]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Address not found"
      });
    }

    return res.json({
      success: true,
      message: "Shipping address updated successfully"
    });

  } catch (error) {
    logger.error(`Update address error | ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

/* =========================
   DELETE SHIPPING ADDRESS
========================= */
const deleteShippingAddress = async (req, res) => {
  try {
    const userId = req.user.id;
    const addressId = req.params.id;

    const [result] = await db.execute(
      "DELETE FROM shipping_addresses WHERE id = ? AND user_id = ?",
      [addressId, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Address not found"
      });
    }

    return res.json({
      success: true,
      message: "Address deleted successfully"
    });

  } catch (error) {
    logger.error(`Delete address error | ${error.message}`);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};

module.exports = {
  addShippingAddress,
  getShippingAddresses,
  updateShippingAddress,
  deleteShippingAddress
};
