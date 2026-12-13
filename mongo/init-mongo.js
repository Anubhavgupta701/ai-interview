const dbName = process.env.MONGO_INITDB_DATABASE || "interviewer_rk";
const appUser = process.env.MONGO_APP_USER || "app_user";
const appPassword = process.env.MONGO_APP_PASSWORD;

if (!appPassword) {
  throw new Error("MONGO_APP_PASSWORD environment variable is required.");
}

const appDb = db.getSiblingDB(dbName);
const existingUser = appDb.getUser(appUser);

if (!existingUser) {
  appDb.createUser({
    user: appUser,
    pwd: appPassword,
    roles: [{ role: "readWrite", db: dbName }],
  });
  print(`Created least-privilege user '${appUser}' on database '${dbName}'.`);
} else {
  print(`User '${appUser}' already exists on database '${dbName}'.`);
}
