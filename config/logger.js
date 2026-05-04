const winston = require('winston');
const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    winston.format.printf(
      (info) => `[${info.timestamp}] ${info.level.toUpperCase()}: ${info.message}`
    )
  ),
  transports: [
    // error logs
    new winston.transports.File({
      filename: "logs/error.log",
      level: "error",
    }),

    // all logs
    new winston.transports.File({
      filename: "logs/combined.log",
    }),
  ],
});

// development me console pe bhi dikhe
if (process.env.NODE_ENV !== "production") {
  logger.add(
    new winston.transports.Console({
      format: winston.format.simple(),
    })
  );
}

module.exports = logger;
