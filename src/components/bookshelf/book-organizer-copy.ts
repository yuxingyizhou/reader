import type {OrganizerField,PilotGroup} from '@/lib/library/book-organizer';

export const fieldNames:Record<OrganizerField,string>={intro:'简介',category:'主类',tags:'主题标签'};
export const groupNames:Record<PilotGroup,string>={isbn:'有效 ISBN',identity:'无 ISBN，有书名和作者',review:'同名或译本疑难书'};
export const sampleSizes:Record<PilotGroup,number>={isbn:12,identity:10,review:8};
export const groups=['isbn','identity','review'] as const;
const messages:Record<string,string>={
 ORGANIZER_KEY_REQUIRED:'请填写或保留当前服务的密钥，再测试连接。',
 ORGANIZER_ENDPOINT:'请输入已在服务器允许的 HTTPS 服务地址。',
 ORGANIZER_OUTPUT:'模型返回了词表外、类型错误或超量的建议。',
 ORGANIZER_UPSTREAM:'模型服务暂时无法响应。请检查连接后重试。',
 ORGANIZER_CATALOG_UNAVAILABLE:'书目来源暂时无法查询，请稍后重试。',
 ORGANIZER_PILOT_SAMPLE:'试跑样本或核对结果不符合要求，请检查三组样本及中文译本标记。',
 ORGANIZER_PILOT_REQUIRED:'请先完成 30 本试跑并核对版本。',
 ORGANIZER_SOURCE_WITHDRAWN:'这条来源的公开授权已撤回。',
 ORGANIZER_PROPOSAL:'预览已过期，请重新预览。',
 REVISION_CONFLICT:'设置已变更，请重新打开整理资料。',
 RATE_LIMITED:'请求过于频繁，请稍后重试。',
 invalid_isbn:'ISBN 校验失败，请核对书上的号码。',
 title_only:'缺少作者线索，请先核对版本。',
 ambiguous:'找到多个候选，请核对版本。',
 edition_conflict:'目录资料与书架记录不一致，请核对书名、作者和版本信息。',
 confirm_edition:'找到一条目录记录，请核对后确认版本。',
 confirm_romanized:'ISBN 一致，目录使用拉丁字母著录。请核对书名和作者后选择此版本。',
 no_version:'当前目录资料中未找到可确认的版本。',
 already_filled:'已有内容',
 insufficient_public_evidence:'缺少可公开使用的内容证据',
 insufficient_subjects:'缺少足够具体的主题资料',
 no_confirmed_version:'待核对版本',
 model_unconfigured:'尚未配置模型',
 no_matching_terms:'词表中没有足够匹配的建议',
 no_writable_fields:'空白字段已被锁定或已填写',
 permission_changed:'自动整理权限已变更'
};
export const organizerMessage=(cause:unknown)=>messages[cause instanceof Error?cause.message:String(cause)]||'暂时无法完成，请重试。';
