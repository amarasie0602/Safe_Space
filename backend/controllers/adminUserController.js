const mongoose = require('mongoose');
const User = require('../models/User');
const Post = require('../models/Post');
const Thread = require('../models/Thread');
const Reply = require('../models/Reply');
const Report = require('../models/Report');
const Notification = require('../models/Notification');
const PushSubscription = require('../models/PushSubscription');
const Booking = require('../models/Booking');
const Review = require('../models/Review');
const { logAdminAction } = require('../utils/auditLog');

const findTargetUser = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(404).json({ message: 'User not found' });
    return null;
  }
  const user = await User.findById(id);
  if (!user) {
    res.status(404).json({ message: 'User not found' });
    return null;
  }
  if (user.role === 'admin') {
    res.status(400).json({ message: 'Cannot moderate an admin account' });
    return null;
  }
  return user;
};

const suspendUser = async (req, res) => {
  const user = await findTargetUser(req, res);
  if (!user) return;

  const days = Number(req.body?.days) || 7;
  user.status = 'suspended';
  user.suspendedUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await user.save();

  await logAdminAction({
    actor: req.user.id,
    action: 'user_suspended',
    targetType: 'user',
    targetId: user._id,
    reason: req.body?.reason,
    metadata: { pseudonym: user.pseudonym, days, suspendedUntil: user.suspendedUntil },
  });

  res.json({ pseudonym: user.pseudonym, status: user.status, suspendedUntil: user.suspendedUntil });
};

const banUser = async (req, res) => {
  const user = await findTargetUser(req, res);
  if (!user) return;

  user.status = 'banned';
  user.suspendedUntil = undefined;
  await user.save();

  await logAdminAction({
    actor: req.user.id,
    action: 'user_banned',
    targetType: 'user',
    targetId: user._id,
    reason: req.body?.reason,
    metadata: { pseudonym: user.pseudonym },
  });

  res.json({ pseudonym: user.pseudonym, status: user.status });
};

const reinstateUser = async (req, res) => {
  const user = await findTargetUser(req, res);
  if (!user) return;

  user.status = 'active';
  user.suspendedUntil = undefined;
  await user.save();

  await logAdminAction({
    actor: req.user.id,
    action: 'user_reinstated',
    targetType: 'user',
    targetId: user._id,
    reason: req.body?.reason,
    metadata: { pseudonym: user.pseudonym },
  });

  res.json({ pseudonym: user.pseudonym, status: user.status });
};

const deleteUser = async (req, res) => {
  const user = await findTargetUser(req, res);
  if (!user) return;
  if (user._id.toString() === req.user.id) {
    return res.status(400).json({ message: 'You cannot remove your own admin account' });
  }

  const [posts, threads] = await Promise.all([
    Post.find({ author: user._id }).select('_id'),
    Thread.find({ author: user._id }).select('_id'),
  ]);
  const postIds = posts.map((post) => post._id);
  const threadIds = threads.map((thread) => thread._id);
  const replies = await Reply.find({
    $or: [
      { author: user._id },
      { post: { $in: postIds } },
      { thread: { $in: threadIds } },
    ],
  }).select('_id');
  const replyIds = replies.map((reply) => reply._id);

  await Promise.all([
    Post.deleteMany({ _id: { $in: postIds } }),
    Thread.deleteMany({ _id: { $in: threadIds } }),
    Reply.deleteMany({ _id: { $in: replyIds } }),
    Report.deleteMany({
      $or: [
        { reporter: user._id },
        { targetType: 'user', targetId: user._id },
        { targetType: 'post', targetId: { $in: postIds } },
        { targetType: 'thread', targetId: { $in: threadIds } },
        { targetType: 'reply', targetId: { $in: replyIds } },
      ],
    }),
    Notification.deleteMany({ recipient: user._id }),
    PushSubscription.deleteMany({ user: user._id }),
    Booking.deleteMany({ user: user._id }),
    Review.deleteMany({ user: user._id }),
    Post.updateMany(
      { reactions: { $elemMatch: { user: user._id } } },
      { $pull: { reactions: { user: user._id } } }
    ),
    Thread.updateMany(
      { upvotedBy: user._id },
      { $pull: { upvotedBy: user._id }, $inc: { upvotes: -1 } }
    ),
    User.updateMany(
      {
        _id: { $ne: user._id },
        $or: [
          { savedPosts: { $in: postIds } },
          { blockedUsers: user._id },
        ],
      },
      { $pull: { savedPosts: { $in: postIds }, blockedUsers: user._id } }
    ),
  ]);

  await User.findByIdAndDelete(user._id);
  await logAdminAction({
    actor: req.user.id,
    action: 'user_deleted',
    targetType: 'user',
    targetId: user._id,
    metadata: { pseudonym: user.pseudonym, postsDeleted: postIds.length, threadsDeleted: threadIds.length },
  });

  res.status(204).send();
};

module.exports = { suspendUser, banUser, reinstateUser, deleteUser };
