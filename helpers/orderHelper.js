
const LOW_STOCK_LIMIT = 5;

const createFinalOrder = async (
  conn,
  userId,
  totalAmount, // (ignore karenge, khud calculate karenge)
  orderItems,
  shippingAddressId
) => {

  if (!orderItems || orderItems.length === 0) {
    throw new Error("No items provided for order");
  }

  let subtotal = 0;
  let totalGst = 0;

  /* 1️⃣ Create empty order first */
  const [order] = await conn.execute(
    `INSERT INTO orders
     (user_id, total_amount, final_amount, status)
     VALUES (?, ?, ?, 'PAID')`,
    [userId, 0, 0] // temporary (baad me update karenge)
  );

  const orderId = order.insertId;

  /* 2️⃣ Process items + stock + GST */
  for (const item of orderItems) {

    const [[product]] = await conn.execute(
      "SELECT weights FROM products WHERE id=? FOR UPDATE",
      [item.product_id]
    );

    if (!product) throw new Error("Product not found");

    let weights = JSON.parse(product.weights || "[]");

    const variantIndex = weights.findIndex(
      v => Number(v.weight_kg) === Number(item.weight_kg)
    );

    if (variantIndex === -1)
      throw new Error("Weight variant not found");

    if (weights[variantIndex].quantity < item.quantity)
      throw new Error("Stock changed. Please retry.");

    /* 🔻 STOCK REDUCE */
    weights[variantIndex].quantity -= item.quantity;

    weights[variantIndex].in_stock =
      weights[variantIndex].quantity > 0;

    weights[variantIndex].is_low_stock =
      weights[variantIndex].quantity <= LOW_STOCK_LIMIT;

    await conn.execute(
      "UPDATE products SET weights=? WHERE id=?",
      [JSON.stringify(weights), item.product_id]
    );

    /* 🔥 GST CALCULATION FIX */
    const baseAmount = Number(item.price) * Number(item.quantity);

    const gstPercent = Number(item.gst_percent || 0);
    const gstAmount = (baseAmount * gstPercent) / 100;

    subtotal += baseAmount;
    totalGst += gstAmount;

    /* 🧾 SAVE ORDER ITEM */
    await conn.execute(
      `INSERT INTO order_items
       (order_id, product_id, weight_kg, quantity, price, gst_percent, gst_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        item.product_id,
        item.weight_kg,
        item.quantity,
        item.price,
        gstPercent,
        gstAmount
      ]
    );
  }

  /* 3️⃣ FINAL TOTAL CALCULATION */
  const finalAmount = subtotal + totalGst;

  /* 🔥 UPDATE ORDER TOTALS */
  await conn.execute(
    `UPDATE orders 
     SET total_amount=?, final_amount=? 
     WHERE id=?`,
    [subtotal, finalAmount, orderId]
  );

  /* 4️⃣ SAVE ADDRESS */
  const [rows] = await conn.execute(
    "SELECT * FROM shipping_addresses WHERE id=? AND user_id=?",
    [shippingAddressId, userId]
  );

  if (!rows.length)
    throw new Error("Invalid shipping address");

  const address = rows[0];

  await conn.execute(
    `INSERT INTO order_addresses
     (order_id, full_name, phone, address_line1,
      address_line2, city, state, postal_code, country)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      orderId,
      address.full_name,
      address.phone,
      address.address_line1,
      address.address_line2,
      address.city,
      address.state,
      address.postal_code,
      address.country
    ]
  );

  return orderId;
};

module.exports = { createFinalOrder };