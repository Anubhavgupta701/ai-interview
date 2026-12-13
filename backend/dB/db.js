import mongoose from "mongoose";

const connectdB=async()=>{
    try {
        await mongoose.connect(process.env.MONGO_URL)
        console.log("Db connected successfully ")
    } catch (error) {
        console.log("Error connectg to databse ",error)
    }
}

export default connectdB;