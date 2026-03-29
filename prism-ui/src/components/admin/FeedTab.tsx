import { useEffect, useState, useCallback, useMemo } from 'react';
import { createPost, deletePost, updatePost, getS3UploadUrl } from '../../api/admin';
import type { CreatePostPayload } from '../../api/admin';
import { getPosts, getConfig } from '../../api/client';
import type { Post } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import {
    Megaphone,
    Trash2,
    Paperclip,
    ExternalLink,
    Pencil,
    Send,
    X,
    RefreshCw,
    TrendingUp,
    Sparkles,
    Flame,
    Target,
    Award,
    MoreVertical,
    Upload
} from 'lucide-react';
import IconMorphLoader from '../IconMorphLoader';

interface FeedTabProps {
    userRole: 'admin' | 'hod' | 'student';
    userDept?: string;
    statsData?: {
        prismScore?: number;
        streak?: number;
        topDomain?: string;
    };
}

export default function FeedTab({ userRole, userDept, statsData }: FeedTabProps) {
    const { userInfo } = useAuth();

    // ── Feed / Announcements State ──────────────────────────────────────
    const [posts, setPosts] = useState<Post[]>([]);
    const [postsLoading, setPostsLoading] = useState(false);
    const [postsErr, setPostsErr] = useState('');
    const [availableDepts, setAvailableDepts] = useState<string[]>([]);

    // permissions
    const canPost = userRole === 'admin' || userRole === 'hod';

    const [postForm, setPostForm] = useState<Partial<CreatePostPayload>>({
        title: '',
        content: '',
        type: 'General',
        target_dept: 'Public',
        action_link: ''
    });
    const [postMediaFile, setPostMediaFile] = useState<File | null>(null);
    const [isCreatingPost, setIsCreatingPost] = useState(false);
    const [postMsg, setPostMsg] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
    const [isDeletingPost, setIsDeletingPost] = useState<string | null>(null);
    const [editingPostId, setEditingPostId] = useState<string | null>(null);
    const [showOptionsPostId, setShowOptionsPostId] = useState<string | null>(null);

    // Filters
    const [typeFilter, setTypeFilter] = useState('All');
    const [deptFilter, setDeptFilter] = useState('All');

    // ── Load Config (Departments) ─────────────────────────────────────────
    useEffect(() => {
        getConfig().then(cfg => {
            setAvailableDepts(cfg.departments.map(d => d.id));
        }).catch(console.error);
    }, []);

    // ── Feed / Announcements Data ─────────────────────────────────────────
    const loadPosts = useCallback(async () => {
        // Don't fetch if non-admin and department isn't loaded yet
        if (userRole !== 'admin' && !userDept) return;

        setPostsLoading(true);
        setPostsErr('');
        try {
            let deptToFetch = 'ALL';
            if (userRole === 'admin') {
                deptToFetch = deptFilter === 'All' ? 'ALL' : deptFilter;
            } else {
                deptToFetch = userDept || 'ALL';
            }

            const data = await getPosts(deptToFetch);
            setPosts(data);
        } catch (e: any) {
            setPostsErr(e?.response?.data?.error ?? e.message ?? 'Failed to load posts');
        } finally {
            setPostsLoading(false);
        }
    }, [userRole, userDept, deptFilter]);

    useEffect(() => {
        loadPosts();
    }, [loadPosts]);

    async function handleCreatePost(e: React.FormEvent) {
        e.preventDefault();
        if (!canPost) return;
        setPostMsg(null);

        if (!postForm.title?.trim() || !postForm.content?.trim()) {
            setPostMsg({ type: 'err', msg: 'Title and content are required.' });
            return;
        }

        setIsCreatingPost(true);
        try {
            let media_url = editingPostId ? (posts.find(p => p.post_id === editingPostId)?.media_url || '') : '';

            if (postMediaFile) {
                const urlRes = await getS3UploadUrl(postMediaFile.name, postMediaFile.type);
                const uploadRes = await fetch(urlRes.upload_url, {
                    method: 'PUT',
                    body: postMediaFile,
                    headers: { 'Content-Type': postMediaFile.type }
                });

                if (!uploadRes.ok) {
                    throw new Error(`Media Upload Failed: ${uploadRes.statusText}`);
                }

                media_url = urlRes.file_url;
            }

            let authorName = userInfo?.full_name || (userRole === 'admin' ? 'System Admin' : 'Department HOD');
            if (userRole === 'hod' && userDept) {
                authorName = `HOD-${userDept}`;
            }

            const payload: CreatePostPayload = {
                title: postForm.title!,
                content: postForm.content!,
                type: postForm.type!,
                target_dept: postForm.target_dept || 'Public',
                author: authorName,
                author_id: userInfo?.user_id || 'unknown',
                media_url,
                action_link: postForm.action_link
            };

            if (editingPostId) {
                // If editing, we mark it as edited in the payload if the title or content changed
                // (Backend should handle setting the is_edited flag, but we'll include it here for clarity)
                await updatePost(editingPostId, { ...payload });
                setPostMsg({ type: 'ok', msg: 'Post updated successfully!' });
            } else {
                await createPost(payload);
                setPostMsg({ type: 'ok', msg: 'Post published successfully!' });
            }

            setPostForm({ title: '', content: '', type: 'General', target_dept: 'Public', action_link: '' });
            setPostMediaFile(null);
            setEditingPostId(null);
            loadPosts();
        } catch (err: any) {
            setPostMsg({ type: 'err', msg: err?.response?.data?.error ?? err.message ?? `Failed to ${editingPostId ? 'update' : 'create'} post` });
        } finally {
            setIsCreatingPost(false);
        }
    }

    const handleEditPost = (post: Post) => {
        setEditingPostId(post.post_id);
        setPostForm({
            title: post.title,
            content: post.content,
            type: post.type,
            target_dept: post.target_dept,
            action_link: post.action_link
        });
        setShowOptionsPostId(null);
        // Scroll to the edit form
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleCancelEdit = () => {
        setEditingPostId(null);
        setPostForm({ title: '', content: '', type: 'General', target_dept: 'Public', action_link: '' });
        setPostMsg(null);
    };

    async function handleDeletePost(postId: string) {
        if (!userInfo?.user_id) return;
        setIsDeletingPost(postId);
        try {
            await deletePost(postId, userInfo.user_id, userRole.toUpperCase());
            loadPosts();
        } catch (err: any) {
            alert(err?.response?.data?.error || 'Failed to delete post')
        } finally {
            setIsDeletingPost(null);
        }
    }

    const filteredPosts = useMemo(() => {
        let result = posts;

        if (typeFilter !== 'All') {
            result = result.filter(p => p.type === typeFilter);
        }

        if (userRole !== 'admin' && deptFilter !== 'All') {
            if (deptFilter === 'Public') {
                result = result.filter(p => p.target_dept === 'Public');
            } else if (deptFilter === 'MyDept') {
                result = result.filter(p => p.target_dept === userDept);
            }
        }

        return result;
    }, [posts, typeFilter, deptFilter, userRole, userDept]);

    const getBadgeClass = (type: string) => {
        const t = type.toLowerCase();
        if (t.includes('job')) return 'badge-job';
        if (t.includes('workshop')) return 'badge-workshop';
        if (t.includes('event')) return 'badge-event';
        if (t.includes('alert') || t.includes('important')) return 'badge-important';
        return 'badge-general';
    };

    return (
        <div className="adm-panel" style={{ background: 'transparent', padding: 0 }}>
            <div className="feed-layout-grid">
                {/* Left Col: The Feed Viewer */}
                <div className="feed-main-col">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
                        <div>
                            <h2 className="service-title" style={{ margin: 0, fontSize: 26, display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <Megaphone size={26} color="var(--color-primary)" /> Announcements
                            </h2>
                            <p className="section-desc" style={{ margin: '8px 0 0 0' }}>
                                {userRole === 'admin' ? 'Viewing all announcements across departments.' : `Showing public and ${userDept || 'your'} department announcements.`}
                            </p>
                        </div>
                        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                            <select
                                className="input"
                                style={{ width: 'auto', padding: '6px 12px', height: '38px', fontSize: '14px', borderRadius: 12 }}
                                value={deptFilter}
                                onChange={e => setDeptFilter(e.target.value)}
                            >
                                <option value="All">All Announcements</option>
                                {userRole === 'admin' ? (
                                    availableDepts.map(d => <option key={d} value={d}>{d}</option>)
                                ) : (
                                    <>
                                        <option value="Public">Public Only</option>
                                        <option value="MyDept">My Dept Only</option>
                                    </>
                                )}
                            </select>

                            <select
                                className="input"
                                style={{ width: 'auto', padding: '6px 12px', height: '38px', fontSize: '14px', borderRadius: 12 }}
                                value={typeFilter}
                                onChange={e => setTypeFilter(e.target.value)}
                            >
                                <option value="All">All Types</option>
                                <option value="General">General</option>
                                <option value="Job Opportunity">Job Opportunity</option>
                                <option value="Workshop">Workshop</option>
                                <option value="Event">Event</option>
                                <option value="Important Alert">Important Alert</option>
                            </select>

                            <button className="btn-outline btn-sm" onClick={loadPosts} disabled={postsLoading} style={{ display: 'flex', alignItems: 'center', gap: '8px', height: 38, borderRadius: 12 }}>
                                {postsLoading ? (
                                    <><IconMorphLoader size="sm" inline /> Refreshing...</>
                                ) : (
                                    <><RefreshCw size={16} /> Refresh</>
                                )}
                            </button>
                        </div>
                    </div>

                    {postsErr && (
                        <div className="status-banner status-err" style={{ marginBottom: 20 }}>{postsErr}</div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                        {!userDept && userRole !== 'admin' && !postsLoading ? (
                            <div className="empty-state">Loading your department profile...</div>
                        ) : filteredPosts.length === 0 && !postsLoading ? (
                            <div className="empty-state">No {typeFilter === 'All' ? '' : typeFilter.toLowerCase()} announcements found.</div>
                        ) : (
                            filteredPosts.map(post => {
                                const isAuthor = post.author_id === userInfo?.user_id;
                                const isAdmin = userRole === 'admin';
                                const canDelete = isAdmin || isAuthor;

                                return (
                                    <div key={post.post_id} className="feed-post-card">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                                <span className={`feed-badge ${getBadgeClass(post.type)}`}>
                                                    {post.type}
                                                </span>
                                                <span style={{ fontSize: 13, color: 'var(--color-text-muted)', fontWeight: 500 }}>
                                                    {new Date(post.created_at).toLocaleDateString()} • {post.author}
                                                    {post.is_edited && <span style={{ color: 'var(--color-primary)', opacity: 0.8, fontStyle: 'italic', marginLeft: 6 }}>(Edited)</span>}
                                                </span>
                                            </div>
                                            {canDelete && (
                                                <div style={{ position: 'relative' }}>
                                                    <button
                                                        className="btn-outline"
                                                        style={{ border: 'none', color: 'var(--color-text-muted)', background: 'var(--color-surface-alt)', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', padding: 0, borderRadius: '10px' }}
                                                        onClick={() => setShowOptionsPostId(showOptionsPostId === post.post_id ? null : post.post_id)}
                                                    >
                                                        <MoreVertical size={18} />
                                                    </button>
                                                    {showOptionsPostId === post.post_id && (
                                                        <>
                                                            <div 
                                                                style={{ position: 'fixed', inset: 0, zIndex: 9 }} 
                                                                onClick={() => setShowOptionsPostId(null)} 
                                                            />
                                                            <div className="card" style={{ position: 'absolute', right: 0, top: '40px', zIndex: 10, padding: '8px', minWidth: '130px', boxShadow: 'var(--shadow-lg)', border: '1px solid var(--color-border-light)' }}>
                                                                <button 
                                                                    className="btn-sm" 
                                                                    style={{ width: '100%', justifyContent: 'flex-start', gap: '8px', background: 'transparent', border: 'none', color: 'var(--color-text)', display: 'flex', alignItems: 'center', padding: '8px 12px', borderRadius: '8px', cursor: 'pointer' }}
                                                                    onClick={() => handleEditPost(post)}
                                                                >
                                                                    <Pencil size={14} /> Edit
                                                                </button>
                                                                <div style={{ height: '1px', background: 'var(--color-border-light)', margin: '4px 0' }} />
                                                                <button 
                                                                    className="btn-sm" 
                                                                    style={{ width: '100%', justifyContent: 'flex-start', gap: '8px', background: 'transparent', border: 'none', color: '#ef4444', display: 'flex', alignItems: 'center', padding: '8px 12px', borderRadius: '8px', cursor: 'pointer' }}
                                                                    onClick={() => {
                                                                        if (confirm('Are you sure you want to delete this post?')) {
                                                                            handleDeletePost(post.post_id);
                                                                        }
                                                                        setShowOptionsPostId(null);
                                                                    }}
                                                                    disabled={isDeletingPost === post.post_id}
                                                                >
                                                                    {isDeletingPost === post.post_id ? <IconMorphLoader size="sm" inline /> : <Trash2 size={14} />} Delete
                                                                </button>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <h3 className="feed-post-title">{post.title}</h3>
                                        <p className="feed-post-content">{post.content}</p>

                                        {post.media_url && (
                                            <div style={{ marginTop: 20, borderRadius: 16, overflow: 'hidden', border: '1px solid var(--color-border-light)', background: 'var(--color-bg)', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                                                {post.media_url.match(/\.(jpeg|jpg|gif|png|webp)$/i) ? (
                                                    <img src={post.media_url} alt="Media" style={{ maxWidth: '100%', maxHeight: 400, objectFit: 'contain' }} />
                                                ) : post.media_url.match(/\.(mp4|webm|ogg)$/i) ? (
                                                    <video src={post.media_url} controls style={{ maxWidth: '100%', maxHeight: 400, outline: 'none' }} />
                                                ) : (
                                                    <a href={post.media_url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', padding: 24, textAlign: 'center', color: 'var(--color-primary)', fontWeight: 600, textDecoration: 'none', alignItems: 'center', gap: '10px', fontSize: 15 }}>
                                                        <Paperclip size={20} /> View Attached File
                                                    </a>
                                                )}
                                            </div>
                                        )}

                                        {post.action_link && (
                                            <div style={{ marginTop: 20 }}>
                                                <a href={post.action_link} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ display: 'inline-flex', padding: '10px 20px', textDecoration: 'none', background: 'var(--color-surface-alt)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 12, alignItems: 'center', gap: '8px', fontSize: 13, fontWeight: 700 }}>
                                                    <ExternalLink size={16} /> Action Link
                                                </a>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                        {postsLoading && posts.length > 0 && <div className="adm-skeleton" style={{ height: 100, borderRadius: 24 }} />}
                    </div>
                </div>

                {/* Sidebar Column */}
                <div className="feed-sidebar-col">
                    {/* Student Quick Stats */}
                    {userRole === 'student' && (
                        <>
                            <div className="feed-widget">
                                <h4 className="feed-widget-title">
                                    <TrendingUp size={18} className="text-primary" /> Quick Stats
                                </h4>
                                <div className="feed-stat-row">
                                    <div className="icon-box-primary" style={{ width: 44, height: 44, borderRadius: 12 }}>
                                        <Sparkles size={20} />
                                    </div>
                                    <div>
                                        <div className="feed-stat-value">{statsData?.prismScore?.toFixed(1) || '0.0'}</div>
                                        <div className="feed-stat-label">Overall Average</div>
                                    </div>
                                </div>
                                <div className="feed-stat-row">
                                    <div className="icon-box-primary" style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(251, 191, 36, 0.1)', color: '#D97706' }}>
                                        <Flame size={20} />
                                    </div>
                                    <div>
                                        <div className="feed-stat-value">{statsData?.streak || 0} Days</div>
                                        <div className="feed-stat-label">Activity Streak</div>
                                    </div>
                                </div>
                                <div className="feed-stat-row" style={{ marginBottom: 0 }}>
                                    <div className="icon-box-primary" style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(16, 185, 129, 0.1)', color: '#059669' }}>
                                        <Target size={20} />
                                    </div>
                                    <div>
                                        <div className="feed-stat-value" style={{ fontSize: 14, marginTop: 4 }}>{statsData?.topDomain || 'No Assessments'}</div>
                                        <div className="feed-stat-label">Top Domain</div>
                                    </div>
                                </div>
                            </div>

                            <div className="feed-widget feed-pro-tip">
                                <h4 className="feed-widget-title">
                                    <Award size={18} /> Pro Tip
                                </h4>
                                <p style={{ fontSize: 13, lineHeight: 1.5, margin: 0, opacity: 0.9, fontWeight: 500 }}>
                                    Stay updated with the latest workshops and job opportunities to boost your PRISM score!
                                </p>
                            </div>
                        </>
                    )}

                    {/* Create Post Form (Admin/HOD Only) */}
                    {canPost && (
                        <div className="card" style={{ padding: 24 }}>
                            <h3 className="adm-section-h3" style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Pencil size={18} color="var(--color-primary)" /> {editingPostId ? 'Edit Post' : 'Create New Post'}
                            </h3>
                            <form onSubmit={handleCreatePost} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                                <div className="input-group">
                                    <label className="adm-label">Type</label>
                                    <select className="input" value={postForm.type} onChange={e => setPostForm({ ...postForm, type: e.target.value })} required>
                                        <option value="General">General</option>
                                        <option value="Job Opportunity">Job Opportunity</option>
                                        <option value="Workshop">Workshop</option>
                                        <option value="Event">Event</option>
                                        <option value="Important Alert">Important Alert</option>
                                    </select>
                                </div>

                                {userRole === 'hod' && (
                                    <div className="input-group">
                                        <label className="adm-label">Target Audience</label>
                                        <select className="input" value={postForm.target_dept} onChange={e => setPostForm({ ...postForm, target_dept: e.target.value })} required>
                                            <option value="Public">Public (All Departments)</option>
                                            <option value={userDept}>{userDept} Department</option>
                                        </select>
                                    </div>
                                )}

                                <div className="input-group">
                                    <label className="adm-label">Title</label>
                                    <input className="input" placeholder="Post Title" 
                                        value={postForm.title} onChange={e => setPostForm({ ...postForm, title: e.target.value })} required />
                                </div>

                                <div className="input-group">
                                    <label className="adm-label">Content</label>
                                    <textarea className="input" rows={4} placeholder="Write your announcement here..." 
                                        value={postForm.content} onChange={e => setPostForm({ ...postForm, content: e.target.value })} required />
                                </div>

                                <div className="input-group">
                                    <label className="adm-label">Media Attachment (Optional)</label>
                                    <div className="feed-upload-zone">
                                        <input 
                                            type="file" 
                                            id="post-media-upload" 
                                            style={{ display: 'none' }}
                                            onChange={e => {
                                                if (e.target.files && e.target.files[0]) {
                                                    setPostMediaFile(e.target.files[0]);
                                                }
                                            }}
                                        />
                                        
                                        {!postMediaFile && !(editingPostId && (posts.find(p => p.post_id === editingPostId)?.media_url)) && (
                                            <label htmlFor="post-media-upload" className="upload-trigger">
                                                <div className="upload-icon-container">
                                                    <Upload size={24} />
                                                </div>
                                                <div className="upload-text-container">
                                                    <span className="upload-main-text">Click to upload media</span>
                                                    <span className="upload-sub-text">PNG, JPG, PDF (Max 10MB)</span>
                                                </div>
                                            </label>
                                        )}

                                        {postMediaFile && (
                                            <div className="upload-preview-card">
                                                <div className="upload-preview-info">
                                                    <Paperclip size={18} className="text-primary" />
                                                    <span className="upload-filename">{postMediaFile.name}</span>
                                                </div>
                                                <button type="button" className="icon-btn-sm" onClick={() => setPostMediaFile(null)} title="Remove file">
                                                    <X size={16} />
                                                </button>
                                            </div>
                                        )}

                                        {editingPostId && !postMediaFile && posts.find(p => p.post_id === editingPostId)?.media_url && (
                                            <div className="upload-preview-card existing-media">
                                                <div className="upload-preview-info">
                                                    <ExternalLink size={18} className="text-primary" />
                                                    <span className="upload-filename">Current Attachment</span>
                                                </div>
                                                <label htmlFor="post-media-upload" className="upload-change-btn">
                                                    Change
                                                </label>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="input-group">
                                    <label className="adm-label">Action Link (Optional)</label>
                                    <input className="input" type="url" placeholder="https://" 
                                        value={postForm.action_link || ''} onChange={e => setPostForm({ ...postForm, action_link: e.target.value })} />
                                </div>

                                <button className="btn-primary" type="submit" disabled={isCreatingPost} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                                    {isCreatingPost ? (
                                        <><IconMorphLoader size="sm" inline /> {editingPostId ? 'Updating...' : 'Posting...'}</>
                                    ) : (
                                        <><Send size={18} /> {editingPostId ? 'Update Post' : 'Submit Post'}</>
                                    )}
                                </button>

                                {editingPostId && (
                                    <button type="button" className="btn-outline" onClick={handleCancelEdit} style={{ width: '100%', borderRadius: 12, height: 42 }}>
                                        Cancel Edit
                                    </button>
                                )}

                                {postMsg && (
                                    <div className={`status-banner ${postMsg.type === 'ok' ? 'status-ok' : 'status-err'}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span>{postMsg.msg}</span>
                                        <button type="button" onClick={() => setPostMsg(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center' }}>
                                            <X size={16} />
                                        </button>
                                    </div>
                                )}
                            </form>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
