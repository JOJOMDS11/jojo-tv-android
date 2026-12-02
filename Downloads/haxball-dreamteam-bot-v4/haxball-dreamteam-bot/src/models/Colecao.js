const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Colecao = sequelize.define('Colecao', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  nome: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  descricao: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  cor: {
    type: DataTypes.STRING(7), // hex color #FFFFFF
    defaultValue: '#FFD700'
  },
  icone: {
    type: DataTypes.STRING,
    defaultValue: '⭐'
  },
  ativa: {
    type: DataTypes.BOOLEAN,
    defaultValue: true
  }
}, {
  tableName: 'colecoes',
  timestamps: true
});

module.exports = Colecao;
