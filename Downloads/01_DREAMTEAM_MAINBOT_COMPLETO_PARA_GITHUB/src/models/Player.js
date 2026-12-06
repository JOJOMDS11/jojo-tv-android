import mongoose from 'mongoose';

const playerSchema = new mongoose.Schema({
  // ...existing code...
  colecao: { type: mongoose.Schema.Types.ObjectId, ref: 'Colecao' },
  // ...existing code...
});

const Player = mongoose.model('Player', playerSchema);

export default Player;