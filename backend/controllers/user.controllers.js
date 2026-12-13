export const getCurrentUser=async(req, res) => {
    try {
        const userId=req.user.id;
        const user=await User.findById(userId);
        if(!user){
            return res.status(404).json({success:false,message:"User not found"});
        }

    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, message: "failed to get current user" });
    }
};