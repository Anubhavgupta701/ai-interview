import "dotenv/config";
import express from "express";
import connectdB from "./dB/db.js";
import cookieParser from "cookie-parser";
import cors from "cors";
import authRouter from "./routes/auth.route.js";
import userRouter from "./routes/user.route.js";
import { isAuth } from "./midleware/isAuth.js";
import { googleSignIn, logout } from "./controllers/auth.controllers.js";

import dns from "dns";
dns.setServers(["1.1.1.1","8.8.8.8"]);
const app=express();

app.use(cors({
    origin: process.env.CORS_ORIGIN || "http://localhost:5173",
    credentials: true
}));


const PORT=process.env.PORT || 8000;

connectdB();



app.use(express.json());
app.use(cookieParser());


app.use("/api/auth",authRouter);
app.use("/api/user",userRouter);

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});