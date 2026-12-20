require("dotenv").config();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required; this command only resets a Supabase Postgres account.");
}

const bcrypt = require("bcryptjs");
const { get, run, close } = require("../src/db");

function promptValue(message, { hidden = false } = {}) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== "function") {
    return Promise.reject(new Error("Run this command in an interactive terminal so the password can be entered privately."));
  }

  return new Promise((resolve, reject) => {
    let value = "";
    const wasRaw = stdin.isRaw;

    function finish(error) {
      stdin.removeListener("data", onData);
      stdin.setRawMode(wasRaw);
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    }

    function onData(chunk) {
      for (const character of chunk) {
        if (character === "\u0003" || character === "\u0004") {
          finish(new Error("Password reset cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          if (value.length) {
            value = Array.from(value).slice(0, -1).join("");
            if (!hidden) stdout.write("\b \b");
          }
          continue;
        }
        if (character >= " ") {
          value += character;
          if (!hidden) stdout.write(character);
        }
      }
    }

    stdout.write(message);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
  });
}

async function resetUserPassword() {
  const email = (await promptValue("Email of the account to reset: ")).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid account email.");
  }

  const user = await get("SELECT id,email,role FROM users WHERE email=?", [email]);
  if (!user) {
    throw new Error("No user with that email exists; no data was changed.");
  }
  console.log(`Account found: ${user.email} (${user.role}, id ${user.id}).`);

  const password = await promptValue("New password (12-128 characters; input hidden): ", { hidden: true });
  if (password.length < 12 || password.length > 128) {
    throw new Error("Password must be between 12 and 128 characters.");
  }
  const confirmation = await promptValue("Confirm new password (input hidden): ", { hidden: true });
  if (password !== confirmation) {
    throw new Error("Passwords do not match; no data was changed.");
  }

  const approval = await promptValue("Type RESET to save the new hash and revoke active sessions: ");
  if (approval !== "RESET") {
    throw new Error("Confirmation did not match; no data was changed.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const result = await run(
    "UPDATE users SET password_hash=?,token_version=token_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND email=?",
    [passwordHash, user.id, user.email]
  );
  if (result.changes !== 1) {
    throw new Error("The account changed during reset; no account was updated.");
  }

  console.log(`Password reset for ${user.email}. Existing sessions have been revoked.`);
}

async function main() {
  try {
    await resetUserPassword();
  } catch (error) {
    console.error(`Password reset failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    try {
      await close();
    } catch (error) {
      console.error(`Database connection close failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

main();
