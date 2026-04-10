import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';

const Register = () => {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ display_name: displayName, email, password }),
      });
      if (response.ok) {
        const data = await response.json();
        console.log('Registered:', data.user);
        navigate('/rooms');
      } else {
        const errorData = await response.json();
        alert(errorData.error || 'Failed to register');
      }
    } catch (error) {
      console.error('Registration error:', error);
      alert('An error occurred during registration.');
    }
  };

  return (
    <Layout showNav={false}>
    <section className="card auth">
      <div className="auth__hero">
        <img src="/img/register.png" alt="" />
      </div>
      <h1>Inscription</h1>
      <p className="muted">Crée ton profil et rejoins une room.</p>

      <form onSubmit={handleSubmit} className="form">
        <label>Nom affiché</label>
        <input
          name="display_name"
          type="text"
          placeholder="Ton nom"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          required
        />

        <label>Email</label>
        <input
          name="email"
          type="email"
          placeholder="ex: user@ensiasd.ma"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <label>Mot de passe</label>
        <input
          name="password"
          type="password"
          minLength="6"
          placeholder="Minimum 6 caractères"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <button className="btn btn--primary" type="submit">
          Créer un compte
        </button>
      </form>

      <div className="auth__alt">
        <span className="muted">Déjà un compte ?</span>
        <Link to="/login">Se connecter</Link>
      </div>
    </section>
    </Layout>
  );
};

export default Register;

