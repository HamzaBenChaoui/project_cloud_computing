import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';

const Rooms = () => {
  const [memberships, setMemberships] = useState([]);
  const [roomName, setRoomName] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  useEffect(() => {
    const fetchRooms = async () => {
      try {
        const response = await fetch('/api/rooms');
        if (response.ok) {
          const data = await response.json();
          setMemberships(data);
        } else {
          console.error('Failed to fetch rooms');
        }
      } catch (error) {
        console.error('Error fetching rooms:', error);
      }
    };
    fetchRooms();
  }, []);

  const handleCreateRoom = async (e) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roomName }),
      });
      if (response.ok) {
        const newRoom = await response.json();
        setMemberships([...memberships, { room: newRoom.room, role: 'president' }]);
        setRoomName('');
      } else {
        const errorData = await response.json();
        alert(errorData.error || 'Failed to create room');
      }
    } catch (error) {
      console.error('Create room error:', error);
      alert('An error occurred while creating the room.');
    }
  };

  const handleJoinRoom = async (e) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite_code: inviteCode }),
      });
      if (response.ok) {
        const newRoom = await response.json();
        setMemberships([...memberships, { room: newRoom.room, role: 'member' }]);
        setInviteCode('');
      } else {
        const errorData = await response.json();
        alert(errorData.error || 'Failed to join room');
      }
    } catch (error) {
      console.error('Join room error:', error);
      alert('An error occurred while joining the room.');
    }
  };

  return (
    <Layout>
    <div className="grid grid--2">
      <section className="card">
        <div className="page-title">
          <img className="page-title__icon" src="/img/session.png" alt="" />
          <div>
            <h1>Mes rooms</h1>
            <p className="muted">Crée une room ou rejoins avec un code d’invitation.</p>
          </div>
        </div>

        {memberships.length > 0 ? (
          <div className="roomlist">
            {memberships.map((m) => (
              <Link className="roomlist__item" to={`/room/${m.room.id}`} key={m.room.id}>
                <div className="roomlist__title">
                  <img className="roomlist__icon" src="/img/session.png" alt="" />
                  <span>{m.room.name}</span>
                </div>
                <div className="roomlist__meta">
                  <span className="pill">{m.role}</span>
                  <span className="muted">
                    Code: <strong>{m.room.invite_code}</strong>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty">Aucune room pour l’instant.</div>
        )}
      </section>

      <aside className="stack">
        <section className="card">
          <div className="card-title-row">
            <img className="card-title-row__icon" src="/img/creer.png" alt="" />
            <h2>Créer une room</h2>
          </div>
          <form className="form" onSubmit={handleCreateRoom}>
            <label>Nom</label>
            <input
              name="name"
              type="text"
              placeholder="ex: Projet Cloud"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              required
            />
            <button className="btn btn--primary" type="submit">
              Créer
            </button>
          </form>
        </section>

        <section className="card">
          <div className="card-title-row">
            <img className="card-title-row__icon" src="/img/rejoindre.png" alt="" />
            <h2>Rejoindre une room</h2>
          </div>
          <form className="form" onSubmit={handleJoinRoom}>
            <label>Code d’invitation</label>
            <input
              name="invite_code"
              type="text"
              placeholder="ex: 8H3K9P2Q"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              required
            />
            <button className="btn" type="submit">
              Rejoindre
            </button>
          </form>
        </section>
      </aside>
    </div>
    </Layout>
  );
};

export default Rooms;

