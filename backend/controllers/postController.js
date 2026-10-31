const Post = require('../models/Post');
const Reply = require('../models/Reply');
const Report = require('../models/Report');
const User = require('../models/User');
const { logAdminAction } = require('../utils/auditLog');

// Safety-critical: keywords that trigger auto-flagging for moderation review.
// Any post whose content matches one of these is hidden from the public feed
// until a moderator/admin clears it. False positives are preferred over
// missed risk content.
const RISK_KEYWORDS = [
  'suicide',
  'self-harm',
  'self harm',
  'kill myself',
  'end my life',
  'want to die',
];

// Safety-critical: called on every post creation. Do not weaken this check
// without moderator sign-off — it is the only gate before content is public.
const containsRiskKeyword = (content) => {
  const lower = content.toLowerCase();
  return RISK_KEYWORDS.some((keyword) => lower.includes(keyword));
};

const createPost = async (req, res) => {
  const { category, content } = req.body;
  const flagged = containsRiskKeyword(content);

  const created = await Post.create({
    author: req.user.id,
    category,
    content,
    flagged,
    status: flagged ? 'under_review' : 'visible',
  });

  const post = await Post.findById(created._id).populate('author', 'pseudonym avatarId');
  res.status(201).json(post);
};

const getPosts = async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);

  const [posts, total] = await Promise.all([
    Post.find({ status: 'visible' })
      .populate('author', 'pseudonym avatarId')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Post.countDocuments({ status: 'visible' }),
  ]);

  res.json({ posts, page, hasMore: page * limit < total, total });
};

const adminGetPosts = async (req, res) => {
  const posts = await Post.find()
    .populate('author', 'pseudonym avatarId')
    .sort({ createdAt: -1 });

  res.json(posts);
};

const updatePost = async (req, res) => {
  const { category, content } = req.body;

  if (category !== undefined && !Post.schema.path('category').enumValues.includes(category)) {
    return res.status(400).json({ message: 'Invalid post category' });
  }
  if (content !== undefined && (typeof content !== 'string' || !content.trim() || content.length > 5000)) {
    return res.status(400).json({ message: 'content must be a non-empty string of 5000 characters or fewer' });
  }
  if (category === undefined && content === undefined) {
    return res.status(400).json({ message: 'Provide a category or content to update' });
  }

  const post = await Post.findOne({ _id: req.params.id, author: req.user.id });
  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }

  if (category !== undefined) post.category = category;
  if (content !== undefined) post.content = content;

  post.flagged = containsRiskKeyword(post.content);
  post.status = post.flagged ? 'under_review' : 'visible';
  await post.save();
  await post.populate('author', 'pseudonym avatarId');

  res.json(post);
};

const removePost = async (post, req) => {
  const replies = await Reply.find({ post: post._id }).select('_id');
  const replyIds = replies.map((reply) => reply._id);

  await Promise.all([
    Reply.deleteMany({ post: post._id }),
    Report.deleteMany({
      $or: [
        { targetType: 'post', targetId: post._id },
        { targetType: 'reply', targetId: { $in: replyIds } },
      ],
    }),
    User.updateMany({ savedPosts: post._id }, { $pull: { savedPosts: post._id } }),
  ]);
  await Post.findByIdAndDelete(post._id);

  if (req.user.role === 'admin') {
    await logAdminAction({
      actor: req.user.id,
      action: 'post_deleted',
      targetType: 'post',
      targetId: post._id,
      metadata: { category: post.category, authorId: String(post.author) },
    });
  }
};

const deleteOwnPost = async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, author: req.user.id });
  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }

  await removePost(post, req);
  res.status(204).send();
};

const updatePostStatus = async (req, res) => {
  const { status } = req.body;
  const post = await Post.findByIdAndUpdate(req.params.id, { status }, { new: true });

  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }

  res.json(post);
};

const adminDeletePost = async (req, res) => {
  const post = await Post.findById(req.params.id);

  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }

  await removePost(post, req);
  res.status(204).send();
};

const emptyCounts = () => Object.fromEntries(Post.REACTION_TYPES.map((t) => [t, 0]));

const countReactions = (reactions) => {
  const counts = emptyCounts();
  reactions.forEach((r) => { counts[r.type] = (counts[r.type] || 0) + 1; });
  return counts;
};

const toggleReaction = async (req, res) => {
  const { type } = req.body;
  if (!Post.REACTION_TYPES.includes(type)) {
    return res.status(400).json({ message: `type must be one of: ${Post.REACTION_TYPES.join(', ')}` });
  }

  const post = await Post.findById(req.params.id).select('reactions');
  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }

  const userId = req.user.id;
  const existing = post.reactions.find((r) => r.user.toString() === userId);

  if (existing && existing.type === type) {
    post.reactions = post.reactions.filter((r) => r.user.toString() !== userId);
  } else if (existing) {
    existing.type = type;
  } else {
    post.reactions.push({ user: userId, type });
  }
  await post.save();

  const userReaction = post.reactions.find((r) => r.user.toString() === userId);
  res.json({ counts: countReactions(post.reactions), userReaction: userReaction ? userReaction.type : null });
};

const getCategoryCounts = async (req, res) => {
  const results = await Post.aggregate([
    { $match: { status: 'visible' } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);

  res.json(Object.fromEntries(results.map((r) => [r._id, r.count])));
};

module.exports = {
  createPost,
  getPosts,
  adminGetPosts,
  updatePost,
  deleteOwnPost,
  updatePostStatus,
  adminDeletePost,
  toggleReaction,
  getCategoryCounts,
};
