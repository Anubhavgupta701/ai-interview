import User from "../models/user.models.js";
import { genToken } from "../dB/token.js";

export const googleSignIn = async (req, res) => {
    try {
        const { name,email } = req.body;
        let user=await User.findOne({email});
        if(!user){
            user=await User.create({username: name, email});
        }
        let token=await genToken({id:user._id});
    res.cookie("token", token, {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    });
    return res.status(200).json({success:true,message:"User signed in successfully",user,token});
} catch (error) {
    return res.status(500).json({message:"Internal server error",error:error.message});
}}

export const logout = async (req, res) => {
    try{
       res.clearCookie("token", { httpOnly: true, secure: true, sameSite: "none" });
         return res.status(200).json({success:true,message:"User logged out successfully"});

    }catch (error) {
        return res.status(500).json({message:"Internal server error",error:error.message});
    }
}
