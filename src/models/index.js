const { Sequelize, DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const User = require('./user')(sequelize, DataTypes);
const Service = require('./service')(sequelize, DataTypes);
const Availability = require('./availability')(sequelize, DataTypes);
const Booking = require('./booking')(sequelize, DataTypes);

const db = {
  sequelize,
  Sequelize,
  User,
  Service,
  Availability,
  Booking,
};

// Register associations after every model has been defined.
for (const model of Object.values(db)) {
  if (model && typeof model.associate === 'function') {
    model.associate(db);
  }
}

module.exports = db;
