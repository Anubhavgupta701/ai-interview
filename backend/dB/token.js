import jwt from "jsonwebtoken";
const genToken=async(userId)=>{
    try{
        const token=jwt.sign({id:userId},process.env.JWT_SECRET,{expiresIn:"1d"});
        return token;
    } catch (error) {
        console.error("Error generating token:", error);
        throw error;
    }
};

export { genToken };