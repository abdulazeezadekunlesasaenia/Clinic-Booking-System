module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define(
    'User',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: DataTypes.STRING(100),
        allowNull: false,
        validate: {
          notEmpty: true,
          len: [2, 100],
        },
      },
      email: {
        type: DataTypes.STRING(254),
        allowNull: false,
        unique: true,
        validate: {
          isEmail: true,
        },
      },
      passwordHash: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      role: {
        type: DataTypes.ENUM('admin', 'provider', 'customer'),
        allowNull: false,
        defaultValue: 'customer',
        validate: {
          isIn: [['admin', 'provider', 'customer']],
        },
      },
    },
    {
      tableName: 'users',
    }
  );

  User.associate = ({ Service, Availability, Booking }) => {
    User.hasMany(Service, { foreignKey: 'providerId', as: 'services' });
    User.hasMany(Availability, { foreignKey: 'providerId', as: 'availability' });
    User.hasMany(Booking, { foreignKey: 'customerId', as: 'customerBookings' });
    User.hasMany(Booking, { foreignKey: 'providerId', as: 'providerBookings' });
  };

  return User;
};
