import { useContext, useState } from 'react';
import api from '../api/axios';
import AnonymousAvatar from './AnonymousAvatar';
import CategoryTag from './CategoryTag';
import { timeAgo } from '../utils/timeAgo';
import { ToastContext } from '../context/ToastContext';
import { AuthContext } from '../context/AuthContext';
import { SavedPostsContext } from '../context/SavedPostsContext';
import PostOptionsMenu from './PostOptionsMenu';
import PostReplies from './PostReplies';
import Icon from './Icon';
import { CATEGORIES } from '../utils/categories';

// Three distinct, real, independently-tracked reaction types (backend:
// Post.reactions, one per user, mutually exclusive) — not decorative, each
// one persists and has its own count.
const REACTIONS = [
  { type: 'heard', label: 'I hear you', icon: 'heart' },
  { type: 'support', label: 'Sending support', icon: 'avatar-embrace' },
  { type: 'beenthere', label: "I've been there", icon: 'avatar-anchor' },
];

const emptyCounts = () => Object.fromEntries(REACTIONS.map((r) => [r.type, 0]));

const countsFromReactions = (reactions = []) => {
  const counts = emptyCounts();
  reactions.forEach((r) => { counts[r.type] = (counts[r.type] || 0) + 1; });
  return counts;
};

const PostCard = ({ post, showFlagged, index = 0, featured = false }) => {
  const { user } = useContext(AuthContext);
  const [displayPost, setDisplayPost] = useState(post);
  const [editing, setEditing] = useState(false);
  const [editCategory, setEditCategory] = useState(post.category);
  const [editContent, setEditContent] = useState(post.content);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [counts, setCounts] = useState(() => countsFromReactions(post.reactions));
  const [userReaction, setUserReaction] = useState(
    () => (user ? (post.reactions || []).find((r) => r.user === user.id)?.type ?? null : null)
  );
  const [showReplies, setShowReplies] = useState(false);
  const { showToast } = useContext(ToastContext);
  const { isSaved, toggleSaved } = useContext(SavedPostsContext);
  const saved = isSaved(post._id);

  const handleReact = async (type) => {
    if (!user) {
      showToast('Log in to react to a post');
      return;
    }
    const prevReaction = userReaction;
    const prevCounts = counts;

    const nextReaction = prevReaction === type ? null : type;
    const nextCounts = { ...prevCounts };
    if (prevReaction) nextCounts[prevReaction] -= 1;
    if (nextReaction) nextCounts[nextReaction] += 1;
    setUserReaction(nextReaction);
    setCounts(nextCounts);

    try {
      const { data } = await api.patch(`/posts/${post._id}/react`, { type });
      setUserReaction(data.userReaction);
      setCounts(data.counts);
    } catch {
      setUserReaction(prevReaction);
      setCounts(prevCounts);
      showToast('Unable to update that reaction right now.');
    }
  };

  const handleReply = () => setShowReplies((prev) => !prev);

  const handleSave = async () => {
    if (!user) {
      showToast('Log in to save a post');
      return;
    }
    try {
      const nowSaved = await toggleSaved(post._id);
      showToast(nowSaved ? 'Post saved' : 'Removed from saved posts');
    } catch {
      showToast('Unable to update saved posts right now.');
    }
  };

  const handleUpdatePost = async (event) => {
    event.preventDefault();
    setSavingEdit(true);
    try {
      const { data } = await api.patch(`/posts/${post._id}`, {
        category: editCategory,
        content: editContent,
      });
      setDisplayPost(data);
      setEditing(false);
      if (data.status !== 'visible') setDeleted(true);
      showToast(data.flagged ? 'Post updated and sent for review' : 'Post updated');
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to update this post right now.');
    } finally {
      setSavingEdit(false);
    }
  };

  if (deleted) return null;

  return (
    <div
      className={`post-card${featured ? ' post-card-featured' : ''}`}
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      {featured && (
        <span className="featured-badge">
          <Icon name="star" size={13} /> Featured Discussion
        </span>
      )}
      <div className="post-card-header">
        <AnonymousAvatar seed={displayPost.author?._id} avatarId={displayPost.author?.avatarId} />
        <div className="post-card-authorline">
          <div className="post-card-meta">
            <strong>{displayPost.author?.pseudonym}</strong>
            <CategoryTag category={displayPost.category} />
          </div>
          <span className="text-muted">{timeAgo(displayPost.createdAt)}</span>
        </div>
        {showFlagged && displayPost.flagged && <span className="badge badge-danger">flagged</span>}
        <PostOptionsMenu
          post={displayPost}
          onEdit={() => {
            setEditCategory(displayPost.category);
            setEditContent(displayPost.content);
            setEditing(true);
          }}
          onDeleted={() => setDeleted(true)}
        />
      </div>
      {editing ? (
        <form className="post-edit-form" onSubmit={handleUpdatePost}>
          <label className="field">
            Category
            <select value={editCategory} onChange={(event) => setEditCategory(event.target.value)}>
              {CATEGORIES.map((category) => (
                <option key={category.value} value={category.value}>{category.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Post
            <textarea
              value={editContent}
              onChange={(event) => setEditContent(event.target.value.slice(0, 500))}
              maxLength={500}
              rows={5}
              required
            />
          </label>
          <div className="card-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={savingEdit || !editContent.trim()}>
              {savingEdit ? 'Saving...' : 'Save changes'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={savingEdit} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : <p className="post-card-content">{displayPost.content}</p>}
      <div className="post-card-reactions">
        {REACTIONS.map((reaction) => (
          <button
            key={reaction.type}
            type="button"
            className={`reaction-btn${userReaction === reaction.type ? ' active' : ''}`}
            onClick={() => handleReact(reaction.type)}
            aria-pressed={userReaction === reaction.type}
            aria-label={reaction.label}
          >
            <Icon name={reaction.icon} size={16} />
            {counts[reaction.type] > 0 && <span className="reaction-count">{counts[reaction.type]}</span>}
            <span className="reaction-label">{reaction.label}</span>
          </button>
        ))}
        <button type="button" className={`reaction-btn${showReplies ? ' active' : ''}`} onClick={handleReply}>
          <Icon name="message" size={16} /> Reply
        </button>
        <button
          type="button"
          className={`reaction-btn reaction-btn-icon-only${saved ? ' active' : ''}`}
          onClick={handleSave}
          aria-label={saved ? 'Remove from saved posts' : 'Save this post'}
          title={saved ? 'Remove from saved posts' : 'Save this post'}
        >
          <Icon name="bookmark" size={16} />
        </button>
      </div>
      {showReplies && <PostReplies postId={post._id} />}
    </div>
  );
};

export default PostCard;
