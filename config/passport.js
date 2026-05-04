const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const db = require('./db.js');

passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.CALLBACK_URL,
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const googleId = profile.id;
        const email = profile.emails[0].value;
        const name = profile.displayName;

        const [[user]] = await db.execute(
          "SELECT * FROM users WHERE email=?",
          [email]
        );

        let finalUser;

        if (user) {
          // 🔗 Link Google if already exists
          if (!user.google_id) {
            await db.execute(
              "UPDATE users SET google_id=?, auth_provider='GOOGLE' WHERE id=?",
              [googleId, user.id]
            );
          }
          finalUser = user;
        } else {
          // 🆕 Create new Google user
          const [result] = await db.execute(
            `INSERT INTO users (name,email,google_id,avatar,auth_provider,is_verified,role)
             VALUES (?,?,?,?, 'GOOGLE',1,'user')`,
            [name, email, googleId]
          );

          finalUser = {
            id: result.insertId,
            role: 'user',
          };
        }

        return done(null, finalUser);
      } catch (err) {
        return done(err, null);
      }
    }
  )
);

module.exports = passport;
