const express = require("express")
const router = express.Router()

// Import user controller functions with error handling
let userController;
try {
  userController = require("../controllers/userController");
} catch (error) {
  throw error;
}

// Validate that all required functions exist
const requiredFunctions = [
  'createUser', 'loginUser', 'getAllUsers', 'getUserById', 
  'updateUser', 'deleteUser', 'getLoggedInUser', 'updateUserProfile', 
  'changePassword', 'getUserStats', 'forgotPassword', 'resetPassword'
];

const missingFunctions = requiredFunctions.filter(funcName => {
  const func = userController[funcName];
  const isValid = typeof func === 'function';
  if (!isValid) {
  }
  return !isValid;
});

if (missingFunctions.length > 0) {
  throw new Error(`Missing required functions in userController: ${missingFunctions.join(', ')}`);
}

// Destructure functions after validation
const {
  createUser,
  loginUser,
  recordSessionActivity,
  logoutUser,
  getAllUsers,
  getUserById,
  updateUser,
  deleteUser,
  getLoggedInUser,
  updateUserProfile,
  changePassword,
  getUserStats,
  forgotPassword,
  resetPassword,
} = userController;

// Import authentication middleware with error handling
let AuthMiddleware;
try {
  AuthMiddleware = require("../middleware/AuthMiddleware");
} catch (error) {
  throw error;
}

// Validate middleware functions
const requiredMiddleware = ['userAuthMiddleware', 'authorizeRoles', 'userVerification', 'checkResourceOwnership'];
const missingMiddleware = requiredMiddleware.filter(middlewareName => {
  const middleware = AuthMiddleware[middlewareName];
  const isValid = typeof middleware === 'function';
  if (!isValid) {
  }
  return !isValid;
});

if (missingMiddleware.length > 0) {
  throw new Error(`Missing required middleware in AuthMiddleware: ${missingMiddleware.join(', ')}`);
}

const {
  userAuthMiddleware,
  authorizeRoles,
  userVerification,
  checkResourceOwnership,
} = AuthMiddleware;

// =========================================================================
// PUBLIC ROUTES (No authentication required)
// =========================================================================
router.post("/login", loginUser)
router.post("/verify", userVerification)
router.post("/forgot-password", forgotPassword)
router.post("/reset-password", resetPassword)
router.post("/reset-password/:token", resetPassword)

// =========================================================================
// PROTECTED ROUTES (Authentication required)
// =========================================================================
router.use(userAuthMiddleware)
router.post("/logout", logoutUser)
router.post("/session/activity", recordSessionActivity)

// User profile routes
router.get("/profile", authorizeRoles("user", "admin"), getLoggedInUser)
router.get("/me", authorizeRoles("user", "admin"), getLoggedInUser)
router.put("/profile", authorizeRoles("user", "admin"), updateUserProfile)
router.put("/change-password", authorizeRoles("user", "admin"), changePassword)

// Admin-only user management routes
router.get("/", authorizeRoles("admin"), getAllUsers)
router.get("/stats", authorizeRoles("admin"), getUserStats)

router.post("/", authorizeRoles("admin"), createUser)

// User-specific routes with ownership check
router.get("/:id", authorizeRoles("user", "admin"), checkResourceOwnership(), getUserById)
router.put("/:id", authorizeRoles("admin"), updateUser)
router.delete("/:id", authorizeRoles("admin"), deleteUser)

module.exports = router
