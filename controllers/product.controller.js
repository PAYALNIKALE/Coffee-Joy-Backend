const db = require("../config/db.js");
const cloudinary = require("cloudinary").v2;
const logger = require("../config/logger.js");

const LOW_STOCK_LIMIT = 5;
const clean = v => (v === undefined ? null : v);

/* =========================
   WEIGHT HELPERS
========================= */

const kgToGrams = kg => Math.round(kg * 1000);

const validateWeightVariants = (variants) => {
  if (!Array.isArray(variants) || !variants.length) {
    throw new Error("At least one weight variant is required");
  }

  return variants.map(v => {
    const weightKg = Number(v.weight_kg);
    const price = Number(v.price);
    const qty = v.quantity !== undefined ? Number(v.quantity) : 0;

    if (Number.isNaN(weightKg) || weightKg <= 0 || weightKg > 999.999) {
      throw new Error("Invalid weight value");
    }

    if (Number.isNaN(price) || price <= 0) {
      throw new Error("Invalid price for weight variant");
    }

    return {
      weight_kg: weightKg,
      weight_grams: kgToGrams(weightKg),
      price,
      discount_price:
        v.discount_price !== null && v.discount_price !== undefined
          ? Number(v.discount_price)
          : null,
      quantity: qty,
      in_stock: qty > 0,
      is_low_stock: qty <= LOW_STOCK_LIMIT,
      sku: v.sku || null
    };
  });
};

const calculateProductStock = (variants) => ({
  in_stock: variants.some(v => v.in_stock),
  is_low_stock: variants.some(v => v.is_low_stock && v.in_stock)
});

const getStockMessage = ({ in_stock, is_low_stock }) => {
  if (!in_stock) return "Out of Stock";
  if (is_low_stock) return "Low Stock";
  return "In Stock";
};

const roastColorMap = {
  light: "#E6C9A8",
  medium: "#B87333",
  dark: "#4E342E"
};

/* =========================
   ADD PRODUCT (FINAL FIX)
========================= */
const addProduct = async (req, res) => {
  try {
    logger.info("Add product request");

    if (!req.body.productData) {
      return res.status(400).json({
        success: false,
        message: "productData is required"
      });
    }

    let productData;
    try {
      productData = JSON.parse(req.body.productData);
    } catch {
      return res.status(400).json({
        success: false,
        message: "Invalid JSON in productData"
      });
    }

    // ✅ FIX: weights productData ke andar se lo
    if (!Array.isArray(productData.weights)) {
      return res.status(400).json({
        success: false,
        message: "weights must be an array"
      });
    }

    if (!req.files || req.files.length < 2 || req.files.length > 4) {
      return res.status(400).json({
        success: false,
        message: "Minimum 2 and maximum 4 images required"
      });
    }

    const [existing] = await db.execute(
      "SELECT id FROM products WHERE slug = ?",
      [productData.slug]
    );

    if (existing.length) {
      return res.status(400).json({
        success: false,
        message: "Product with this slug already exists"
      });
    }

    const imageUrls = await Promise.all(
      req.files.map(f =>
        cloudinary.uploader
          .upload(f.path, { folder: "products" })
          .then(r => r.secure_url)
      )
    );

    const weightVariants = validateWeightVariants(productData.weights);
    const stockFlags = calculateProductStock(weightVariants);

    const isSubscribable =
      productData.is_subscribable === true ||
      productData.is_subscribable === "true";

   await db.execute(
  `INSERT INTO products (
    name, slug, reviews,
    category_id,
    category_level_1, category_level_2, category_level_3,
    description, roast_level, roast_color,
    in_stock, is_low_stock,
    images, best_seller, is_subscribable, weights
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [
    clean(productData.name),
    clean(productData.slug),
    clean(productData.reviews ?? 0),
    clean(productData.category_id),   
    clean(productData.category_level_1),
    clean(productData.category_level_2),
    clean(productData.category_level_3),
    clean(productData.description),
    clean(productData.roast_level),
    roastColorMap[productData.roast_level] || null,
    stockFlags.in_stock,
    stockFlags.is_low_stock,
    JSON.stringify(imageUrls),
    clean(productData.best_seller ?? false),
    isSubscribable,
    JSON.stringify(weightVariants)
  ]
);


    res.status(201).json({
      success: true,
      message: "Product added successfully",
      stockMessage: getStockMessage(stockFlags)
    });

  } catch (err) {
    logger.error("Add product error", err);
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

module.exports = { addProduct };


/* =========================
   GET ALL PRODUCTS
========================= */
const getAllProducts = async (req, res) => {
  try {
    const [rows] = await db.execute("SELECT * FROM products ORDER BY id DESC");

    res.json({
      success: true,
      products: rows.map(p => ({
        ...p,
        weights: JSON.parse(p.weights || "[]"),
        is_subscribable: !!p.is_subscribable,
        stockMessage: getStockMessage(p),
      })),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* =========================
   GET SINGLE PRODUCT
========================= */
const getProduct = async (req, res) => {
  try {
    const { identifier } = req.params;

    const [rows] = await db.execute(
      "SELECT * FROM products WHERE slug = ? OR id = ?",
      [identifier, identifier]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const p = rows[0];
    res.json({
      success: true,
      product: {
        ...p,
        weights: JSON.parse(p.weights || "[]"),
        is_subscribable: !!p.is_subscribable,
        stockMessage: getStockMessage(p),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* =========================
   UPDATE PRODUCT
========================= */
const updateProduct = async (req, res) => {
  try {
    const { identifier } = req.params;
    const data = req.body.productData
      ? JSON.parse(req.body.productData)
      : req.body;

    const [rows] = await db.execute(
      "SELECT * FROM products WHERE slug = ? OR id = ?",
      [identifier, identifier]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    if (data.weights) {
      const variants = validateWeightVariants(data.weights);
      const stock = calculateProductStock(variants);
      data.weights = JSON.stringify(variants);
      data.in_stock = stock.in_stock;
      data.is_low_stock = stock.is_low_stock;
    }

    if (data.roast_level) {
      data.roast_color = roastColorMap[data.roast_level] || null;
    }

    Object.keys(data).forEach(k => data[k] === undefined && delete data[k]);
    const fields = Object.keys(data);
    if (!fields.length) {
      return res.json({ success: true, message: "Nothing to update" });
    }

    await db.execute(
      `UPDATE products SET ${fields.map(f => `${f}=?`).join(", ")} WHERE id=?`,
      [...fields.map(f => clean(data[f])), rows[0].id]
    );

    res.json({ success: true, message: "Product updated successfully" });

  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* =========================
   DELETE PRODUCT
========================= */
const deleteProduct = async (req, res) => {
  try {
    const { identifier } = req.params;

    const [rows] = await db.execute(
      "SELECT id FROM products WHERE slug = ? OR id = ?",
      [identifier, identifier]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    await db.execute("DELETE FROM products WHERE id = ?", [rows[0].id]);
    res.json({ success: true, message: "Product deleted successfully" });

  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  addProduct,
  getAllProducts,
  getProduct,
  updateProduct,
  deleteProduct,
};
