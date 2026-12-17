#[test]
fn cabin_shader_is_valid_wgsl() {
    let src = include_str!("../src/cabin.wgsl");
    let module = naga::front::wgsl::parse_str(src)
        .unwrap_or_else(|err| panic!("{}", err.emit_to_string(src)));
    naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::empty(),
    )
    .validate(&module)
    .unwrap_or_else(|err| panic!("{}", err.emit_to_string(src)));
}
