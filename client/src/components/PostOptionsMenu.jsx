import { useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import api from '../api/axios';
import { ToastContext } from '../context/ToastContext';
import { AuthContext } from '../context/AuthContext';
import { BlockedUsersContext } from '../context/BlockedUsersContext';
import ConfirmDialog from './ConfirmDialog';

const PostOptionsMenu = ({ post, onEdit, onDeleted }) => {
  const [open, setOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const menuRef = useRef(null);
  const { showToast } = useContext(ToastContext);
  const { user } = useContext(AuthContext);
  const { blockUser } = useContext(BlockedUsersContext);
  const isOwner = user?.id === post.author?._id;
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpen(false);
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleReportPost = async () => {
    await api.post('/reports', {
      targetType: 'post',
      targetId: post._id,
      reason: 'Reported from post feed for review.',
    });
    showToast('Report submitted. Our moderators will review it.');
    setConfirmAction(null);
  };

  const handleReportUser = async () => {
    await api.post('/reports', {
      targetType: 'user',
      targetId: post.author?._id,
      reason: 'User reported from post feed for review.',
    });
    showToast('Report submitted. Our moderators will review it.');
    setConfirmAction(null);
  };

  const handleBlockUser = async () => {
    try {
      await blockUser(post.author?._id);
      showToast("User blocked. You won't see their posts anymore.");
    } catch {
      showToast('Unable to block that user right now.');
    } finally {
      setConfirmAction(null);
    }
  };

  const handleDeletePost = async () => {
    setDeleting(true);
    try {
      await api.delete(isAdmin ? `/admin/posts/${post._id}` : `/posts/${post._id}`);
      onDeleted?.();
      showToast('Post deleted');
      setConfirmAction(null);
    } catch (err) {
      showToast(err.response?.data?.message || 'Unable to delete this post right now.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="post-options" ref={menuRef}>
      <button
        type="button"
        className="post-options-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Post options"
        title="Post options"
        aria-haspopup="true"
        aria-expanded={open}
      >
        ⋯
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="post-options-menu"
            role="menu"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15, ease: [0.4, 0, 0.2, 1] }}
          >
            {isOwner && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onEdit?.();
                }}
              >
                Edit post
              </button>
            )}
            {(isOwner || isAdmin) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setConfirmAction('delete');
                }}
              >
                Delete post
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setConfirmAction('post');
              }}
            >
              Report post
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setConfirmAction('user');
              }}
            >
              Report user
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setConfirmAction('block');
              }}
            >
              Block user
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {confirmAction === 'delete' && (
          <ConfirmDialog
            key="delete"
            title="Delete this post?"
            message="This permanently deletes the post and its replies. This cannot be undone."
            confirmLabel={deleting ? 'Deleting...' : 'Delete post'}
            danger
            onConfirm={handleDeletePost}
            onCancel={() => !deleting && setConfirmAction(null)}
          />
        )}
        {confirmAction === 'post' && (
          <ConfirmDialog
            key="post"
            title="Report this post?"
            message="Reports help us maintain a safe and respectful community. Our moderators will review it."
            confirmLabel="Report"
            danger
            onConfirm={handleReportPost}
            onCancel={() => setConfirmAction(null)}
          />
        )}
        {confirmAction === 'user' && (
          <ConfirmDialog
            key="user"
            title="Report this user?"
            message="Reports help us maintain a safe and respectful community. Our moderators will review it."
            confirmLabel="Report"
            danger
            onConfirm={handleReportUser}
            onCancel={() => setConfirmAction(null)}
          />
        )}
        {confirmAction === 'block' && (
          <ConfirmDialog
            key="block"
            title="Block this user?"
            message="You won't see posts from this user anymore, on any device you log in from. They won't be notified, and they can still see your posts."
            confirmLabel="Block"
            danger
            onConfirm={handleBlockUser}
            onCancel={() => setConfirmAction(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default PostOptionsMenu;
