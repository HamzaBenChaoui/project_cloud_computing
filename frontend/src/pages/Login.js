import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (response.ok) {
        const data = await response.json();
        console.log('Logged in:', data.user);
        navigate('/rooms');
      } else {
        const errorData = await response.json();
        alert(errorData.error || 'Failed to login');
      }
    } catch (error) {
      console.error('Login error:', error);
      alert('An error occurred during login.');
    }
  };

  return (
    <Layout showNav={false}>
      <section className="card auth">
        <div className="auth__hero">
          <img src="/img/login.png" alt="" />
        </div>
        <h1>Connexion</h1>
        <p className="muted">Accède à tes rooms de collaboration.</p>

        <form onSubmit={handleSubmit} className="form">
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
            placeholder="••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <button className="btn btn--primary" type="submit">Se connecter</button>
        </form>

        <div className="auth__alt">
          <span className="muted">Pas de compte ?</span>
          <Link to="/register">Créer un compte</Link>
        </div>
      </section>
    </Layout>
  );
};

export default Login;
