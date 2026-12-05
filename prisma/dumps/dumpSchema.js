const path = require('path');

const DEFAULT_JSON_PATH = path.join(__dirname, 'master-and-users-dump.json');
const DEFAULT_SQL_PATH = path.join(__dirname, 'master-and-users-dump.sql');
const DEFAULT_FULL_DUMP_SQL_PATH = path.join(__dirname, 'Dump.sql');

const EXCLUDED_TRANSACTIONAL_TABLES = [
  'customers',
  'vehicles',
  'user_device_tokens',
  'advisor_assignment_sequences',
  'gate_entries',
  'job_cards',
  'job_card_approvals',
  'job_card_services',
  'job_card_service_history',
  'job_card_status_logs',
  'job_card_chats',
  'work_assignments',
  'process_stage_tracking',
  'notifications',
  'media_files',
  'audit_logs',
  'audit_log_details'
];

const TABLE_SPECS = {
  states: {
    model: 'state',
    sqlTable: 'states',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'stateName', column: 'state_name', type: 'string' },
      { field: 'stateCode', column: 'state_code', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  districts: {
    model: 'district',
    sqlTable: 'districts',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'stateId', column: 'state_id', type: 'int' },
      { field: 'districtName', column: 'district_name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  serviceCenters: {
    model: 'serviceCenter',
    sqlTable: 'service_centers',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'serviceCenterCode', column: 'service_center_code', type: 'string' },
      { field: 'serviceCenterName', column: 'service_center_name', type: 'string' },
      { field: 'gstNumber', column: 'gst_number', type: 'string' },
      { field: 'contactPhone', column: 'contact_phone', type: 'string' },
      { field: 'contactEmail', column: 'contact_email', type: 'string' },
      { field: 'logoUrl', column: 'logo_url', type: 'string' },
      { field: 'websiteUrl', column: 'website_url', type: 'string' },
      { field: 'tax', column: 'tax', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  locations: {
    model: 'location',
    sqlTable: 'locations',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'serviceCenterId', column: 'service_center_id', type: 'int' },
      { field: 'stateId', column: 'state_id', type: 'int' },
      { field: 'districtId', column: 'district_id', type: 'int' },
      { field: 'locationHeadUserId', column: 'location_head_user_id', type: 'int' },
      { field: 'locationCode', column: 'location_code', type: 'string' },
      { field: 'locationName', column: 'location_name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'locationType', column: 'location_type', type: 'string' },
      { field: 'address', column: 'address', type: 'string' },
      { field: 'city', column: 'city', type: 'string' },
      { field: 'pincode', column: 'pincode', type: 'string' },
      { field: 'latitude', column: 'latitude', type: 'decimal' },
      { field: 'longitude', column: 'longitude', type: 'decimal' },
      { field: 'contactPhone', column: 'contact_phone', type: 'string' },
      { field: 'contactEmail', column: 'contact_email', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' },
      { field: 'kioskKey', column: 'kiosk_key', type: 'string' }
    ]
  },
  roles: {
    model: 'role',
    sqlTable: 'roles',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'name', column: 'name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'description', column: 'description', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  users: {
    model: 'user',
    sqlTable: 'users',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'fullName', column: 'full_name', type: 'string' },
      { field: 'emailId', column: 'email_id', type: 'string' },
      { field: 'mobileNo', column: 'mobile_no', type: 'string' },
      { field: 'dob', column: 'dob', type: 'date' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'licenceNumber', column: 'licence_number', type: 'string' },
      { field: 'emergencyContact', column: 'emergency_contact', type: 'string' },
      { field: 'gender', column: 'gender', type: 'string' },
      { field: 'address', column: 'address', type: 'string' },
      { field: 'passwordHash', column: 'password_hash', type: 'string' },
      { field: 'employeeCode', column: 'employee_code', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'lastLoginAt', column: 'last_login_at', type: 'datetime' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' },
      { field: 'roleId', column: 'role_id', type: 'int' },
      { field: 'locationId', column: 'location_id', type: 'int' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' }
    ]
  },
  menus: {
    model: 'menu',
    sqlTable: 'menus',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'module', column: 'module', type: 'string' },
      { field: 'parentId', column: 'parent_id', type: 'int' },
      { field: 'name', column: 'name', type: 'string' },
      { field: 'path', column: 'path', type: 'string' },
      { field: 'icon', column: 'icon', type: 'string' },
      { field: 'sequence', column: 'sequence', type: 'int' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  roleMenuPermissions: {
    model: 'roleMenuPermission',
    sqlTable: 'role_menu_permissions',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'roleId', column: 'role_id', type: 'int' },
      { field: 'menuId', column: 'menu_id', type: 'int' },
      { field: 'canRead', column: 'can_read', type: 'boolean' },
      { field: 'canCreate', column: 'can_create', type: 'boolean' },
      { field: 'canUpdate', column: 'can_update', type: 'boolean' },
      { field: 'canDelete', column: 'can_delete', type: 'boolean' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  modules: {
    model: 'module',
    sqlTable: 'modules',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'moduleCode', column: 'module_code', type: 'string' },
      { field: 'moduleName', column: 'module_name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'description', column: 'description', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  statusMasters: {
    model: 'statusMaster',
    sqlTable: 'status_master',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'moduleId', column: 'module_id', type: 'int' },
      { field: 'statusCode', column: 'status_code', type: 'string' },
      { field: 'statusName', column: 'status_name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'description', column: 'description', type: 'string' },
      { field: 'sortOrder', column: 'sort_order', type: 'int' },
      { field: 'isFinal', column: 'is_final', type: 'boolean' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  bays: {
    model: 'bay',
    sqlTable: 'bays',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'locationId', column: 'location_id', type: 'int' },
      { field: 'bayCode', column: 'bay_code', type: 'string' },
      { field: 'bayName', column: 'bay_name', type: 'string' },
      { field: 'bayType', column: 'bay_type', type: 'string' },
      { field: 'statusId', column: 'status_id', type: 'int' },
      { field: 'currentWorkAssignmentId', column: 'current_work_assignment_id', type: 'int' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  serviceCenterSettings: {
    model: 'serviceCenterSetting',
    sqlTable: 'service_center_settings',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'serviceCenterId', column: 'service_center_id', type: 'int' },
      { field: 'locationId', column: 'location_id', type: 'int' },
      { field: 'settingKey', column: 'setting_key', type: 'string' },
      { field: 'settingValue', column: 'setting_value', type: 'string' },
      { field: 'valueType', column: 'value_type', type: 'string' },
      { field: 'description', column: 'description', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  vehicleBrands: {
    model: 'vehicleBrand',
    sqlTable: 'vehicle_brands',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'name', column: 'name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  serviceCategories: {
    model: 'serviceCategory',
    sqlTable: 'service_categories',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'name', column: 'name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'description', column: 'description', type: 'string' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  serviceItems: {
    model: 'serviceItem',
    sqlTable: 'service_items',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'categoryId', column: 'category_id', type: 'int' },
      { field: 'name', column: 'name', type: 'string' },
      { field: 'slug', column: 'slug', type: 'string' },
      { field: 'description', column: 'description', type: 'string' },
      { field: 'defaultPrice', column: 'default_price', type: 'decimal' },
      { field: 'estimatedMinutes', column: 'estimated_minutes', type: 'int' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  stageTimeLimits: {
    model: 'stageTimeLimit',
    sqlTable: 'stage_time_limits',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'locationId', column: 'location_id', type: 'int' },
      { field: 'moduleId', column: 'module_id', type: 'int' },
      { field: 'statusId', column: 'status_id', type: 'int' },
      { field: 'stageCode', column: 'stage_code', type: 'string' },
      { field: 'allowedMinutes', column: 'allowed_minutes', type: 'int' },
      { field: 'repeatIntervalMinutes', column: 'repeat_interval_minutes', type: 'int' },
      { field: 'isActive', column: 'is_active', type: 'boolean' },
      { field: 'createdById', column: 'created_by', type: 'int' },
      { field: 'modifiedById', column: 'modified_by', type: 'int' },
      { field: 'createdAt', column: 'created_at', type: 'datetime' },
      { field: 'updatedAt', column: 'updated_at', type: 'datetime' }
    ]
  },
  stageTimeLimitRecipients: {
    model: 'stageTimeLimitRecipient',
    sqlTable: 'stage_time_limit_recipients',
    columns: [
      { field: 'id', column: 'id', type: 'int' },
      { field: 'stageTimeLimitId', column: 'stage_time_limit_id', type: 'int' },
      { field: 'roleId', column: 'role_id', type: 'int' },
      { field: 'userId', column: 'user_id', type: 'int' }
    ]
  }
};

const TABLE_ORDER = [
  'states',
  'districts',
  'serviceCenters',
  'locations',
  'roles',
  'users',
  'menus',
  'roleMenuPermissions',
  'modules',
  'statusMasters',
  'bays',
  'serviceCenterSettings',
  'vehicleBrands',
  'serviceCategories',
  'serviceItems',
  'stageTimeLimits',
  'stageTimeLimitRecipients'
];

const parseCliArgs = (argv) => {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
};

const describeConnectionTarget = (connectionUrl) => {
  if (!connectionUrl) return '(not set)';
  const hostMatch = connectionUrl.match(/^sqlserver:\/\/([^;]+)/i);
  const dbMatch = connectionUrl.match(/database=([^;]+)/i);
  const host = hostMatch ? hostMatch[1] : 'unknown-host';
  const database = dbMatch ? dbMatch[1] : 'unknown-db';
  return `${host} / ${database}`;
};

module.exports = {
  DEFAULT_JSON_PATH,
  DEFAULT_SQL_PATH,
  DEFAULT_FULL_DUMP_SQL_PATH,
  EXCLUDED_TRANSACTIONAL_TABLES,
  TABLE_SPECS,
  TABLE_ORDER,
  parseCliArgs,
  describeConnectionTarget
};
