import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import Layout from '../components/Layout';

const Room = () => {
  const { roomId } = useParams();
  const [room, setRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [isPresident, setIsPresident] = useState(false);
  const [notes, setNotes] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [checklist, setChecklist] = useState([]);
  const [newCheckItem, setNewCheckItem] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [openPanel, setOpenPanel] = useState(null);
  const [documents, setDocuments] = useState([]);
  const chatEndRef = useRef(null);
  const [pdfViewerUrl, setPdfViewerUrl] = useState(null);


  useEffect(() => {
    const fetchRoomDetails = async () => {
      try {
        const response = await fetch(`/api/rooms/${roomId}`);
        if (response.ok) {
          const data = await response.json();
          setRoom(data);
          setMembers(data.members || []);
          setIsPresident(data.is_president);
          setMessages(data.messages || []);
          setChecklist(data.checklist || []);
          setDocuments(data.documents || []);
          setNotes(data.notes_md || "");
          // On ne met à jour l'input QUE si l'utilisateur n'a pas encore commencé à écrire
          // ou si le panneau n'est pas ouvert pour éviter d'écraser la saisie en cours.
          if (openPanel !== 'notes' && (!notesInput || notesInput === "# Notes")) {
            setNotesInput(data.notes_md || "");
          }
          if (data.current_user) {
            setCurrentUser(data.current_user);
          }
        } else {
          console.error('Failed to fetch room details');
        }
      } catch (error) {
        console.error('Error fetching room details:', error);
      }
    };

    fetchRoomDetails();
    const interval = setInterval(fetchRoomDetails, 5000);
    return () => clearInterval(interval);
  }, [roomId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (content) => {
    if (!content.trim()) return;
    try {
      await fetch(`/api/rooms/${roomId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
    } catch (error) {
      console.error('Send message error:', error);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(e.target.value);
      e.target.value = '';
    }
  };

  const handleSaveNotes = async (e) => {
    e.preventDefault();
    try {
      await fetch(`/api/rooms/${roomId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes_md: notesInput }),
      });
      setNotes(notesInput);
      alert('Notes enregistrées !');
    } catch (error) {
      console.error('Save notes error:', error);
    }
  };

  const handleAddCheckItem = async (e) => {
    e.preventDefault();
    if (!newCheckItem.trim()) return;
    try {
      await fetch(`/api/rooms/${roomId}/checklist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newCheckItem }),
      });
      setNewCheckItem('');
      const res = await fetch(`/api/rooms/${roomId}`);
      if (res.ok) {
        const data = await res.json();
        setChecklist(data.checklist || []);
      }
    } catch (error) {
      console.error('Add check item error:', error);
    }
  };

  const handleToggleCheckItem = async (itemId) => {
    try {
      await fetch(`/api/rooms/${roomId}/checklist/${itemId}/toggle`, { method: 'POST' });
      const res = await fetch(`/api/rooms/${roomId}`);
      if (res.ok) {
        const data = await res.json();
        setChecklist(data.checklist || []);
      }
    } catch (error) {
      console.error('Toggle check item error:', error);
    }
  };

  const handleDeleteCheckItem = async (itemId) => {
    try {
      await fetch(`/api/rooms/${roomId}/checklist/${itemId}`, { method: 'DELETE' });
      setChecklist(checklist.filter(item => item.id !== itemId));
    } catch (error) {
      console.error('Delete check item error:', error);
    }
  };

  const handleUploadDocument = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch(`/api/rooms/${roomId}/documents/upload`, {
        method: 'POST',
        body: formData,
      });
      if (response.ok) {
        const res = await fetch(`/api/rooms/${roomId}`);
        if (res.ok) {
          const data = await res.json();
          setDocuments(data.documents || []);
          alert('Document uploadé avec succès !');
        }
        e.target.value = '';
      } else {
        console.error('Upload error:', await response.text());
      }
    } catch (error) {
      console.error('Upload document error:', error);
    }
  };

  const copyText = async (text) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      console.error('Clipboard error:', error);
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch (error) {
      console.error('Clipboard fallback error:', error);
      return false;
    }
  };

  const handleCopyCode = async () => {
    const ok = await copyText(room.invite_code);
    alert(ok ? "Code d'invitation copié !" : "Impossible de copier. Veuillez copier manuellement.");
  };

  const handleAiSubmit = async () => {
    if (!aiPrompt.trim()) return;
    setAiLoading(true);
    try {
      const response = await fetch(`/api/rooms/${roomId}/ai/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      if (response.ok) {
        const data = await response.json();
        const answer = data.answer || '';
        if (answer) {
          setMessages((prev) => [
            ...prev,
            {
              id: `ai-${Date.now()}`,
              user_id: 'ai',
              content: `[IA] ${answer}`,
            },
          ]);
        }
        setAiPrompt('');
      } else {
        console.error('AI response error:', await response.text());
      }
    } catch (error) {
      console.error('AI error:', error);
    }
    setAiLoading(false);
  };

  const copyInviteCode = () => {
    handleCopyCode();
  };

const openPdf = (url) => {
  // On force le port 5000 pour les requêtes API afin d'éviter que le routeur React
  // ne tente d'intercepter la navigation dans l'iframe.
  const absoluteUrl = url.startsWith('/api') 
    ? `http://localhost:5000${url}`
    : (url.startsWith('http') ? url : window.location.origin + url);
  setPdfViewerUrl(absoluteUrl);
};

  if (!room) return <Layout><div className="card" style={{ textAlign: 'center', padding: '40px' }}>Chargement...</div></Layout>;

  return (
    <Layout>
      <div className="room-page">
        <div className="room-header container">
          <div className="room-title">
            <img className="icon" src="/img/chat.png" alt="" />
            <div>
              <h1>{room.name}</h1>
              <div className="muted">
                Code d'invitation : <strong>{room.invite_code}</strong>
                <button className="btn btn--ghost btn--small" onClick={copyInviteCode} type="button" style={{ marginLeft: '8px' }}>Copier</button>
              </div>
            </div>
          </div>
          <Link className="btn btn--ghost" to="/rooms">Retour</Link>
        </div>

        <div className="tabs container">
          <a className="tab" href="#chat"><img className="tab__icon" src="/img/chat.png" alt="" />Chat</a>
          <button className="tab" type="button" onClick={() => setOpenPanel('notes')}><img className="tab__icon" src="/img/note.png" alt="" />Notes</button>
          <button className="tab" type="button" onClick={() => setOpenPanel('checklist')}><img className="tab__icon" src="/img/check_list.png" alt="" />Checklist</button>
          <button className="tab" type="button" onClick={() => setOpenPanel('docs')}><img className="tab__icon" src="/img/pdf.png" alt="" />Documents</button>
        </div>

        <div className="left-fabs" aria-label="Outils de room">
          <button className="left-fab" type="button" data-tooltip="Notes" title="Notes" aria-label="Ouvrir notes" onClick={() => setOpenPanel('notes')}>
            <img src="/img/note.png" alt="" />
          </button>
          <button className="left-fab" type="button" data-tooltip="Checklist" title="Checklist" aria-label="Ouvrir checklist" onClick={() => setOpenPanel('checklist')}>
            <img src="/img/check_list.png" alt="" />
          </button>
          <button className="left-fab" type="button" data-tooltip="Fichier PDF" title="Documents" aria-label="Ouvrir documents" onClick={() => setOpenPanel('docs')}>
            <img src="/img/pdf.png" alt="" />
          </button>
          <button className="left-fab left-fab--ia" type="button" onClick={() => setAiOpen(true)} data-tooltip="IA" title="Assistant IA" aria-label="Ouvrir l'assistant IA">
            <img src="/animation/ia.gif" alt="" />
          </button>
        </div>

        <div className={`room-underlay ${openPanel ? 'is-blurred' : ''}`} id="roomUnderlay">
          <div className="grid room-main container">
            <section className="card" id="chat">
              <div className="card__header">
                <h2>Chat</h2>
                <div className="chat-actions">
                  <div className="muted small"><span className="status-dot"></span> Synchronisation active</div>
                </div>
              </div>

              <div className="chat chat--with-composer" id="chatBox">
                {messages.map((m) => {
                  const isAi = m.content && m.content.startsWith('[IA]');
                  const isMe = currentUser && m.user_id === currentUser.id;
                  return (
                    <div className={`msg ${isMe ? 'msg--me' : ''} ${isAi ? 'msg--ai' : ''}`} key={m.id}>
                      <div className="msg__content">
                        <div className="msg__bubble">{m.content}</div>
                      </div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>
            </section>

            <section className="card" id="members">
              <div className="card__header">
                <h2>Membres</h2>
                <div className="muted small">En ligne : {members.filter(m => m.is_online).length}</div>
              </div>
              <div className="memberlist" id="memberList">
                {members.map((m, i) => (
                  <div className={`member ${m.is_online ? 'is-online' : ''}`} data-user-id={m.user_id} data-slot={m.slot || i} key={i}>
                    <div className="avatar">
                      {m.display_name && m.display_name.charAt(0).toUpperCase()}
                    </div>
                    <div className="member__main">
                      <div className="member__top">
                        <div className="member__name">{m.display_name || 'Membre'}</div>
                        <div className="pill pill--role">
                          <img className="roleicon" src={m.role === 'president' ? '/img/president.png' : '/img/noramal_member.png'} alt="" />
                          <span>{m.role}</span>
                        </div>
                      </div>
                      <div className="member__meta muted small">{m.is_online ? 'En ligne' : 'Hors ligne'}</div>
                    </div>
                    <div className="presence" title="Présence">
                      <span className="presence__dot"></span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="muted small">Le statut se met à jour automatiquement.</p>
            </section>
          </div>
        </div>

        <div className="composer is-ready container" id="composer" style={{ pointerEvents: openPanel ? 'none' : 'auto', opacity: openPanel ? 0.6 : 1 }}>
          <div className="composer__inner">
            <img className="composer__icon" src="/img/profile.png" alt="" />
            <input id="chatInput" className="composer__input" type="text" placeholder="Écrire un message…" onKeyPress={handleKeyPress} />
            <button className="btn btn--primary composer__send" type="button" onClick={(e) => {
              const input = document.getElementById('chatInput');
              handleSendMessage(input.value);
              input.value = '';
            }}>
              <span className="btn__label">Envoyer</span>
            </button>
          </div>
        </div>

        <div
          className="panel-backdrop"
          id="panelBackdrop"
          hidden={!openPanel}
          onClick={() => setOpenPanel(null)}
        ></div>

        <aside className={`tool-panel ${openPanel === 'notes' ? 'is-open' : ''}`} id="panelNotes" aria-label="Notes">
          <div className="tool-panel__header">
            <div className="tool-panel__title"><img className="tool-panel__icon" src="/img/note.png" alt="" />Notes</div>
            <button className="btn btn--ghost" type="button" onClick={() => setOpenPanel(null)}>Fermer</button>
          </div>
          <div className="tool-panel__body">
            <div className="notes">
              <div className="notes__preview">
                <pre style={{ whiteSpace: 'pre-wrap' }}>{notes}</pre>
              </div>
              <form className="form" onSubmit={handleSaveNotes}>
                <label>Éditer</label>
                <textarea name="notes_md" rows="9" placeholder="# Notes…" value={notesInput} onChange={(e) => setNotesInput(e.target.value)}></textarea>
                <button className="btn btn--primary" type="submit" disabled={notesSaving}>
                  {notesSaving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </form>
            </div>
          </div>
        </aside>

        <aside className={`tool-panel ${openPanel === 'checklist' ? 'is-open' : ''}`} id="panelChecklist" aria-label="Checklist">
          <div className="tool-panel__header">
            <div className="tool-panel__title"><img className="tool-panel__icon" src="/img/check_list.png" alt="" />Checklist</div>
            <button className="btn btn--ghost" type="button" onClick={() => setOpenPanel(null)}>Fermer</button>
          </div>
          <div className="tool-panel__body">
            <div className="checklist" id="checklistBox">
              {checklist.map((item) => (
                <div className="check" data-id={item.id} key={item.id}>
                  <button className={`check__toggle ${item.done ? 'is-done' : ''}`} type="button" onClick={() => handleToggleCheckItem(item.id)}>✓</button>
                  <div className={`check__title ${item.done ? 'is-done' : ''}`}>{item.title}</div>
                  <button className="check__del" type="button" onClick={() => handleDeleteCheckItem(item.id)}>Supprimer</button>
                </div>
              ))}
            </div>
            <form className="row" onSubmit={handleAddCheckItem}>
              <input type="text" placeholder="Nouvelle tâche…" value={newCheckItem} onChange={(e) => setNewCheckItem(e.target.value)} />
              <button className="btn" type="submit">Ajouter</button>
            </form>
          </div>
        </aside>

        <aside className={`tool-panel ${openPanel === 'docs' ? 'is-open' : ''}`} id="panelDocs" aria-label="Documents">
          <div className="tool-panel__header">
            <div className="tool-panel__title"><img className="tool-panel__icon" src="/img/pdf.png" alt="" />Documents</div>
            <button className="btn btn--ghost" type="button" onClick={() => setOpenPanel(null)}>Fermer</button>
          </div>
          <div className="tool-panel__body">
            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="docUpload" className="btn btn--primary" style={{ display: 'inline-block', cursor: 'pointer' }}>
                Uploaders un fichier
              </label>
              <input
                id="docUpload"
                type="file"
                style={{ display: 'none' }}
                onChange={handleUploadDocument}
                accept=".pdf,.doc,.docx,.txt,.xlsx"
              />
            </div>
            {documents.length > 0 ? (
              <div className="doclist">
                {documents.map((doc) => (
                  <div className="doclist__item" key={doc.id}>
                    <div className="doclist__left">
                      <img className="doclist__icon" src="/img/pdf.png" alt="" />
                      <div>
                        <div className="doclist__title">{doc.filename}</div>
                        <div className="muted small">{(doc.size_bytes / 1024).toFixed(2)} KB</div>
                      </div>
                    </div>
                              {doc.url && (
              <button
                className="btn btn--ghost btn--small"
                type="button"
                onClick={() => openPdf(doc.url)}
              >
                Voir
              </button>
            )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty">Aucun document pour l'instant.</div>
            )}
          </div>
        </aside>

        <aside className={`ai-panel ${aiOpen ? 'is-open' : ''}`} id="aiPanel" aria-label="Assistant IA">
          <div className="ai-panel__header">
            <div className="ai-panel__title">
              <span className="ai-panel__text">Que vous voulez aujourd'hui ?</span>
              <span className="ai-panel__user">{currentUser?.display_name || 'Utilisateur'}</span>
            </div>
            <button className="btn btn--ghost ai-panel__close" type="button" id="aiClose" onClick={() => setAiOpen(false)}>Fermer</button>
          </div>
          <div className="ai-panel__body">
            <div className="ai-panel__hero" aria-hidden="true">
              <img src="/animation/ia.gif" alt="" />
            </div>
            <label className="ai-panel__label">Prompt</label>
            <textarea id="aiPrompt" rows="6" placeholder="Ex: résume la discussion, propose un plan, explique les décisions…" value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)}></textarea>
            <div className="ai-panel__actions">
              <button className="btn btn--primary ai-panel__send" type="button" onClick={handleAiSubmit} disabled={aiLoading}>
                {aiLoading ? 'Envoi…' : 'Envoyer'}
              </button>
            </div>
            <div className="muted small" id="aiHint">L'IA utilise le contexte du chat.</div>
          </div>
        </aside>
      </div>
{pdfViewerUrl && (
  <div style={{
    position:'fixed', inset:0, background:'rgba(0,0,0,0.6)',
    zIndex:1000, display:'flex', flexDirection:'column',
    alignItems:'center', justifyContent:'center'
  }}>
    <button
      style={{ alignSelf:'flex-end', marginRight:'5%',
        marginBottom:'8px', color:'#fff', background:'none',
        border:'none', fontSize:'18px', cursor:'pointer' }}
      onClick={() => setPdfViewerUrl(null)}
    >✕ Fermer</button>
    <iframe
      src={pdfViewerUrl}
      title="PDF Viewer"
      style={{ width:'90%', height:'85vh',
        borderRadius:'8px', border:'none' }}
    />
  </div>
)}
    </Layout>
  );
};

export default Room;
