const db = require("../config/db");
const puppeteer = require("puppeteer");

// invoice number
const generateInvoiceNumber = () => {
  return "INV-" + Date.now();
};

const createInvoice = async (req, res) => {
  const { orderId } = req.params;

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    // 1. CHECK EXISTING INVOICE
    const [existing] = await connection.execute(
      "SELECT id FROM invoices WHERE order_id=?",
      [orderId],
    );

    if (existing.length > 0) {
      await connection.rollback();
      return res.json({
        success: true,
        message: "Invoice already exists",
        invoice_id: existing[0].id,
      });
    }

    // 2. ORDER
    const [orders] = await connection.execute(
      "SELECT * FROM orders WHERE id=?",
      [orderId],
    );

    if (!orders.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Order not found" });
    }

    const order = orders[0];

    // 3. ORDER ITEMS
    const [items] = await connection.execute(
      "SELECT * FROM order_items WHERE order_id=?",
      [orderId],
    );

    if (!items.length) {
      await connection.rollback();
      return res.status(400).json({ message: "No items found" });
    }

    // 4. PAYMENT
    const [paymentRows] = await connection.execute(
      "SELECT * FROM payments WHERE order_id=? ORDER BY id DESC LIMIT 1",
      [orderId],
    );

    const payment = paymentRows[0] || {};

    // 5. CALCULATION
    let subtotal = 0;
    let totalGst = 0;

    for (const i of items) {
      const qty = Number(i.quantity || 0);
      const price = Number(i.price || 0);
      const gstPercent = Number(i.gst_percent || 0);

      const base = price * qty;
      const gst = (base * gstPercent) / 100;

      subtotal += base;
      totalGst += gst;
    }

    const discount = Number(order.discount_amount || 0);

    // ✅ GST SPLIT
    const cgst = totalGst / 2;
    const sgst = totalGst / 2;
    const igst = 0;

    const total = subtotal + totalGst - discount;

    const invoiceNumber = generateInvoiceNumber();

    // 6. INSERT INVOICE
    const [result] = await connection.execute(
      `INSERT INTO invoices 
      (invoice_number, order_id, user_id, subtotal, discount, cgst, sgst, igst, total_amount, payment_status, payment_method, transaction_id, status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        invoiceNumber,
        orderId,
        order.user_id,
        subtotal,
        discount,
        cgst,
        sgst,
        0,
        total,
        payment.status || "PENDING",
        payment.payment_method || null,
        payment.phonepe_txn_id || payment.transaction_id || null,
        "GENERATED",
      ],
    );

    const invoiceId = result.insertId;

    // 7. INSERT ITEMS (WITH PRODUCT NAME JOIN)
    for (const i of items) {
      const qty = Number(i.quantity || 0);
      const price = Number(i.price || 0);
      const gstPercent = Number(i.gst_percent || 0);

      const baseTotal = price * qty;
      const gstAmount = baseTotal * (gstPercent / 100);

      // product name fetch
      const [p] = await connection.execute(
        "SELECT name FROM products WHERE id=?",
        [i.product_id],
      );

      const productName = p.length ? p[0].name : "Product";

      await connection.execute(
        `INSERT INTO invoice_items 
        (invoice_id, product_id, product_name, weight_kg, quantity, price, gst_percent, gst_amount, subtotal)
        VALUES (?,?,?,?,?,?,?,?,?)`,
        [
          invoiceId,
          i.product_id,
          productName,
          i.weight_kg || 0,
          qty,
          price,
          gstPercent,
          gstAmount,
          baseTotal,
        ],
      );
    }

    await connection.commit();

    return res.json({
      success: true,
      message: "Invoice created",
      invoice_id: invoiceId,
      invoice_number: invoiceNumber,
    });
  } catch (err) {
    await connection.rollback();
    return res.status(500).json({
      message: "Invoice creation failed",
      error: err.message,
    });
  } finally {
    connection.release();
  }
};

const getInvoice = async (req, res) => {
  const { invoiceId } = req.params;

  try {
    // INVOICE
    const [invoice] = await db.execute("SELECT * FROM invoices WHERE id=?", [
      invoiceId,
    ]);

    if (!invoice.length) {
      return res.status(404).json({ message: "Invoice not found" });
    }

    const inv = invoice[0];

    // ITEMS
    const [items] = await db.execute(
      "SELECT * FROM invoice_items WHERE invoice_id=?",
      [invoiceId],
    );

    // USER
    const [user] = await db.execute(
      "SELECT id, name, email FROM users WHERE id=?",
      [inv.user_id],
    );

    // ADDRESS
    const [address] = await db.execute(
      "SELECT * FROM order_addresses WHERE order_id=?",
      [inv.order_id],
    );

    // PAYMENT (IMPORTANT FIX)
    const [payment] = await db.execute(
      `SELECT * FROM payments 
       WHERE order_id=? 
       ORDER BY id DESC LIMIT 1`,
      [inv.order_id],
    );

    const paymentData = payment[0] || null;

    return res.json({
      success: true,
      invoice: inv,
      items,
      user: user[0] || null,
      address: address[0] || null,
      payment: paymentData,
    });
  } catch (err) {
    return res.status(500).json({
      message: "Error fetching invoice",
      error: err.message,
    });
  }
};
const getInvoiceByOrder = async (req, res) => {
  const { orderId } = req.params;

  const [data] = await db.execute("SELECT * FROM invoices WHERE order_id=?", [
    orderId,
  ]);

  res.json({ success: true, invoice: data[0] });
};

const generateInvoicePDF = async (req, res) => {
  const { id } = req.params;

  try {
    // 1. Get invoice
    const [invoiceRows] = await db.execute(
      "SELECT * FROM invoices WHERE id=?",
      [id],
    );

    if (!invoiceRows.length) {
      return res.status(404).json({ message: "Invoice not found" });
    }

    const invoice = invoiceRows[0];

    // 2. Get invoice items
    const [items] = await db.execute(
      "SELECT * FROM invoice_items WHERE invoice_id=?",
      [id],
    );

    // 3. Get address
    const [addressRows] = await db.execute(
      "SELECT * FROM order_addresses WHERE order_id=?",
      [invoice.order_id],
    );
    const address = addressRows[0];

    // 4. Get user
    const [userRows] = await db.execute("SELECT * FROM users WHERE id=?", [
      invoice.user_id,
    ]);
    const user = userRows[0];

    // 5. Get latest successful payment (FIXED)
    const [paymentRows] = await db.execute(
      `SELECT * FROM payments 
   WHERE order_id=? 
   ORDER BY id DESC 
   LIMIT 1`,
      [invoice.order_id],
    );

    // FIXED payment status
    const payment = paymentRows[0] || null;

    const paymentStatus = payment
      ? payment.status
      : invoice.payment_status || "PENDING";

    const paymentMethod = payment?.payment_method || "N/A";

    const transactionId =
      payment?.phonepe_txn_id ||
      payment?.transaction_id ||
      payment?.gateway_txn_id ||
      "N/A";

    console.log("ORDER ID:", invoice.order_id);
    console.log("PAYMENT DATA:", paymentRows);

    // ---------------- HTML TEMPLATE ----------------
    const html = `
    <html>
    <head>
      <style>
        body { font-family: Arial; padding: 20px; }
        .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; }
        .title { font-size: 22px; font-weight: bold; }

        .info { display: flex; justify-content: space-between; margin-top: 20px; }

        table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 20px;
        }

        th, td {
          border: 1px solid #000;
          padding: 8px;
          text-align: center;
        }

        th {
          background: #f2f2f2;
        }

        .right { text-align: right; }

        .summary {
          margin-top: 20px;
          width: 320px;
          float: right;
        }

        .summary td {
          border: none;
        }

        .footer {
          margin-top: 60px;
          text-align: center;
          font-size: 12px;
        }

        .payment-box {
          margin-top: 20px;
          padding: 10px;
          border: 1px solid #000;
        }
      </style>
    </head>

    <body>

      <div class="header">
        <div class="title">GST INVOICE</div>
        <div>Invoice No: ${invoice.invoice_number}</div>
      </div>

      <div class="info">
        <div>
          <h3>Seller</h3>
          <p>Your Company Name</p>
          <p>Mumbai, Maharashtra</p>
          <p>GSTIN: 27ABCDE1234F1Z5</p>
        </div>

        <div>
          <h3>Customer</h3>
          <p>${user?.name || ""}</p>
          <p>${address?.address_line1 || ""}</p>
          <p>${address?.city || ""}, ${address?.state || ""}</p>
          <p>${address?.postal_code || ""}</p>
        </div>
      </div>

      <table>
        <tr>
          <th>Product</th>
          <th>Qty</th>
          <th>Price</th>
          <th>GST %</th>
          <th>GST Amt</th>
          <th>Total</th>
        </tr>

        ${items
          .map((item) => {
            const qty = Number(item.quantity || 0);
            const price = Number(item.price || 0);
            const gstPercent = Number(item.gst_percent || 0);
            const gstAmount = Number(item.gst_amount || 0);
            const total = price * qty + gstAmount;

            return `
            <tr>
              <td>${item.product_name || "Product"}</td>
              <td>${qty}</td>
              <td>₹${price.toFixed(2)}</td>
              <td>${gstPercent}%</td>
              <td>₹${gstAmount.toFixed(2)}</td>
              <td>₹${total.toFixed(2)}</td>
            </tr>
          `;
          })
          .join("")}
      </table>

      <!-- PAYMENT DETAILS -->
      <div class="payment-box">
        <h3>Payment Details</h3>
        <p><b>Status:</b> ${paymentStatus}</p>
        <p><b>Method:</b> ${paymentMethod}</p>
        <p><b>Transaction ID:</b> ${transactionId}</p>
      </div>

      <!-- SUMMARY -->
      <table class="summary">
        <tr><td>Subtotal:</td><td class="right">₹${invoice.subtotal}</td></tr>
        <tr><td>CGST:</td><td class="right">₹${invoice.cgst}</td></tr>
        <tr><td>SGST:</td><td class="right">₹${invoice.sgst}</td></tr>
        <tr><td>Discount:</td><td class="right">₹${invoice.discount}</td></tr>
        <tr>
          <td><b>Total:</b></td>
          <td class="right"><b>₹${invoice.total_amount}</b></td>
        </tr>
      </table>

      <div class="footer">
        Thank you for your purchase ❤️ | Support: support@coffee.barecms.com
      </div>

    </body>
    </html>
    `;

    // ---------------- PDF GENERATION ----------------
    const browser = await puppeteer.launch({
      headless: "new",
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
      ],
    });

    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
    });

    await browser.close();

    // ---------------- SEND PDF ----------------
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename=invoice-${invoice.invoice_number}.pdf`,
    });

    res.send(pdfBuffer);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      message: "PDF generation failed",
      error: err.message,
    });
  }
};
module.exports = {
  createInvoice,
  getInvoice,
  getInvoiceByOrder,
  generateInvoicePDF,
};
